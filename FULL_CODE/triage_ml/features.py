"""Feature engineering for structured vitals, history and multilingual complaints."""
from __future__ import annotations

import re
import warnings
from typing import Any

import numpy as np
import pandas as pd
from scipy.sparse import hstack
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.pipeline import FeatureUnion
from sklearn.preprocessing import Normalizer

from .rules import (
    clean_vitals, get_age_months, get_age_years, is_uninformative_complaint, normalize_complaint,
)

warnings.filterwarnings("ignore", message="This pattern is interpreted as a regular expression.*")

MISSING = {"", "nan", "none", "null", "<na>", "nil", "-", "--", "no", "n/a", "unknown"}


def _text(series: pd.Series) -> pd.Series:
    return series.fillna("").astype(str).str.lower().str.strip()


def _has(text: pd.Series, pattern: str) -> pd.Series:
    return text.str.contains(pattern, regex=True, na=False).astype(int)


def structured_features(df: pd.DataFrame) -> pd.DataFrame:
    """Turn raw intake rows into dense, model-safe numeric features.

    Cleaning matches the safety rule layer, but raw values and missingness
    indicators are kept too so the model can learn from data-entry patterns.
    """
    n = len(df)
    out: dict[str, Any] = {}
    age_y = np.array([get_age_years(r) for _, r in df.iterrows()], dtype=float)
    age_m = np.array([get_age_months(r) for _, r in df.iterrows()], dtype=float)
    out["age_years"] = age_y
    out["age_months"] = age_m
    out["age_log"] = np.log1p(np.maximum(age_y, 0))
    out["is_infant_lt3m"] = (age_m < 3).astype(int)
    out["is_infant_lt12m"] = (age_m < 12).astype(int)
    out["is_child_lt5"] = (age_y < 5).astype(int)
    out["is_child_lt12"] = (age_y < 12).astype(int)
    out["is_child_lt16"] = (age_y < 16).astype(int)
    out["is_adult_ge65"] = (age_y >= 65).astype(int)
    out["is_female"] = (df["sex"].astype(str).str.upper() == "F").astype(int)
    out["is_male"] = (df["sex"].astype(str).str.upper() == "M").astype(int)
    preg_raw = df["pregnant"].astype(str).str.strip().str.upper()
    out["pregnant_yes"] = (preg_raw == "Y").astype(int)
    out["pregnant_no"] = (preg_raw == "N").astype(int)
    out["pregnant_unknown"] = (preg_raw == "UNKNOWN").astype(int)
    mode = df["arrival_mode"].astype(str).str.lower().str.strip()
    out["arrival_ambulance"] = (mode == "ambulance-referred").astype(int)
    out["arrival_brought"] = (mode == "brought by family").astype(int)
    out["arrival_walkin"] = (mode == "walk-in").astype(int)

    for col in ["bp_systolic", "bp_diastolic", "pulse_bpm", "temp_c", "spo2_pct"]:
        raw = pd.to_numeric(df[col], errors="coerce").to_numpy(dtype=float)
        out[f"raw_{col}"] = raw
        out[f"raw_{col}_missing"] = np.isnan(raw).astype(int)

    vit = [clean_vitals(r) for _, r in df.iterrows()]
    sbp = np.array([np.nan if v["sbp"] is None else v["sbp"] for v in vit], dtype=float)
    dbp = np.array([np.nan if v["dbp"] is None else v["dbp"] for v in vit], dtype=float)
    hr = np.array([np.nan if v["hr"] is None else v["hr"] for v in vit], dtype=float)
    temp = np.array([np.nan if v["temp"] is None else v["temp"] for v in vit], dtype=float)
    spo2 = np.array([np.nan if v["spo2"] is None else v["spo2"] for v in vit], dtype=float)
    out.update({"sbp": sbp, "dbp": dbp, "hr": hr, "temp": temp, "spo2": spo2})
    for name, arr in [("sbp", sbp), ("dbp", dbp), ("hr", hr), ("temp", temp), ("spo2", spo2)]:
        out[f"{name}_clean_missing"] = np.isnan(arr).astype(int)
    out["usable_vitals"] = np.array([v["usable_vitals"] for v in vit], dtype=float)
    out["vital_warning_count"] = np.array([len(v["warnings"]) for v in vit], dtype=float)
    # Imputation is for tree splits only; safety rules always use the un-imputed values.
    sbp_i = np.where(np.isnan(sbp), 120.0, sbp)
    dbp_i = np.where(np.isnan(dbp), 80.0, dbp)
    hr_i = np.where(np.isnan(hr), 80.0, hr)
    temp_i = np.where(np.isnan(temp), 37.0, temp)
    spo2_i = np.where(np.isnan(spo2), 98.0, spo2)
    out["pulse_pressure"] = sbp_i - dbp_i
    out["mean_arterial_pressure"] = dbp_i + (sbp_i - dbp_i) / 3.0
    out["shock_index"] = hr_i / np.maximum(sbp_i, 1.0)
    out["fever"] = (temp_i >= 38.0).astype(int)
    out["high_fever"] = (temp_i >= 39.1).astype(int)
    out["hypothermia"] = ((temp_i <= 35.0) & ~np.isnan(temp)).astype(int)
    out["tachycardia"] = (hr_i >= 111).astype(int)
    out["bradycardia"] = (hr_i <= 50).astype(int)
    out["hypoxia"] = (spo2_i < 94).astype(int)
    out["severe_hypoxia"] = (spo2_i < 90).astype(int)
    out["hypotension"] = (sbp_i <= 90).astype(int)
    out["hypertensive_crisis"] = (sbp_i >= 200).astype(int)

    complaints = df["chief_complaint"].map(normalize_complaint)
    out["complaint_len"] = complaints.str.len().to_numpy(dtype=float)
    out["complaint_words"] = complaints.str.split().str.len().fillna(0).to_numpy(dtype=float)
    out["complaint_uninformative"] = complaints.map(is_uninformative_complaint).astype(int).to_numpy()
    out["complaint_has_digit"] = complaints.str.contains(r"\d", regex=True).astype(int).to_numpy()
    out["complaint_has_devanagari"] = complaints.str.contains(r"[\u0900-\u097f]", regex=True).astype(int).to_numpy()
    out["complaint_duration_weeks"] = complaints.str.contains(r"\b(week|haft[ae]|hafte|mahine|month|maasam|maas|saal|year)\b", regex=True).astype(int).to_numpy()
    out["complaint_duration_days"] = complaints.str.contains(r"\b(din|days?|dni|roj|roz|week|haft)\b", regex=True).astype(int).to_numpy()
    out["complaint_emergency_words"] = complaints.str.contains(r"\b(emergency|turant|jaldi|abhi|foran|immediately|urgent)\b", regex=True).astype(int).to_numpy()
    out["complaint_negation"] = complaints.str.contains(r"\b(nahi|nahin|nai|na|not|no|cannot|can't|without)\b", regex=True).astype(int).to_numpy()

    cond = _text(df["known_conditions"])
    out["cond_diabetes"] = _has(cond, r"\b(sugar|diabet\w*|dm|t2dm|t1dm|madhumeh)\b")
    out["cond_hypertension"] = _has(cond, r"\b(bp|htn|hypertension|high\s*bp|blood\s*pressure)\b")
    out["cond_asthma_copd"] = _has(cond, r"\b(asthma|copd|wheez|dam[ae])\b")
    out["cond_tb"] = _has(cond, r"\b(tb|tubercul\w*|kks)\b")
    out["cond_cancer_chemo"] = _has(cond, r"\b(cancer|chemo\w*|malignan\w*|tumou?r|leukemia|lymphoma)\b")
    out["cond_heart"] = _has(cond, r"\b(heart|cad|ihd|angina|mi|cardiac|bypass|stent)\b")
    out["cond_kidney"] = _has(cond, r"\b(kidney|ckd|renal|dialysis)\b")
    out["cond_epilepsy"] = _has(cond, r"\b(epilep\w*|seizure|fits|mirgi)\b")
    out["cond_thyroid"] = _has(cond, r"\b(thyroid|hypothyroid|hyperthyroid)\b")
    out["cond_anemia"] = _has(cond, r"\b(anemi\w*|khoon\s*ki\s*kami|hb\s*low)\b")
    out["cond_pregnancy_related"] = _has(cond, r"\b(pregnan\w*|garbh\w*|anc|pih|pre[-\s]?eclampsia)\b")
    out["cond_none"] = cond.isin(MISSING).astype(int)
    med = _text(df["current_medications"])
    out["med_insulin"] = _has(med, r"\b(insulin|lantus|huminsulin|mixtard)\b")
    out["med_oral_sugar"] = _has(med, r"\b(metformin|glimepiride|glim\w*|sitagliptin|sugar\s*(ki\s*)?(goli|tablet)|glucochand)\b")
    out["med_antihypertensive"] = _has(med, r"\b(amlo\w*|telm\w*|losar\w*|enalap\w*|atenol\w*|metoprol\w*|amlodipine|bp\s*(ki\s*)?(goli|tablet))\b")
    out["med_inhaler"] = _has(med, r"\b(inhaler|salbutamol|formoterol|budesonide|levolin|asthalin|nebul)\b")
    out["med_chemo"] = _has(med, r"\b(chemo\w*|cisplatin|cyclophosphamide|methotrexate|tamoxifen)\b")
    out["med_anticoagulant"] = _has(med, r"\b(warfarin|aspirin|clopidogrel|ecosprin|apixaban|heparin)\b")
    out["med_psych"] = _has(med, r"\b(alcohol|sharab|daru|clonazepam|sleeping\s*pill|nitrazepam|olanzapine|risperidone)\b")
    out["med_none"] = med.isin(MISSING).astype(int)

    frame = pd.DataFrame(out, index=df.index)
    frame = frame.replace([np.inf, -np.inf], np.nan).fillna(0.0).astype(np.float32)
    frame.columns = [f"f_{c}" for c in frame.columns]
    return frame


class TextEmbedder:
    """Multilingual complaint representation: word + character TF-IDF -> SVD embeddings.

    Character n-grams work across English, Hinglish, Devanagari and other
    Latin-script Indian languages without a language-specific tokenizer.
    """

    def __init__(self, n_components: int = 160, random_state: int = 42) -> None:
        self.n_components = n_components
        self.random_state = random_state

    def _build(self, texts: list[str]):
        word = TfidfVectorizer(
            analyzer="word", ngram_range=(1, 2), min_df=2, max_features=24000,
            sublinear_tf=True, strip_accents=None, token_pattern=r"(?u)\b\w+\b",
        )
        char = TfidfVectorizer(
            analyzer="char_wb", ngram_range=(2, 5), min_df=3, max_features=40000,
            sublinear_tf=True,
        )
        tfidf = FeatureUnion([("word", word), ("char", char)])
        X = tfidf.fit_transform(texts)
        n_comp = min(self.n_components, X.shape[1] - 1, X.shape[0] - 1)
        svd = TruncatedSVD(n_components=n_comp, random_state=self.random_state, n_iter=7)
        emb = svd.fit_transform(X)
        norm = Normalizer()
        emb = norm.fit_transform(emb)
        return tfidf, svd, norm

    def fit_transform(self, texts: pd.Series) -> np.ndarray:
        clean = [normalize_complaint(t) for t in texts]
        self.tfidf_, self.svd_, self.norm_ = self._build(clean)
        return self.transform(texts)

    def transform(self, texts: pd.Series) -> np.ndarray:
        clean = [normalize_complaint(t) for t in texts]
        X = self.tfidf_.transform(clean)
        emb = self.svd_.transform(X)
        emb = self.norm_.transform(emb)
        return np.asarray(emb, dtype=np.float32)


def build_features(df: pd.DataFrame, embedder: TextEmbedder) -> pd.DataFrame:
    struct = structured_features(df)
    emb = embedder.transform(df["chief_complaint"])
    emb_df = pd.DataFrame(
        emb, columns=[f"emb_{i:03d}" for i in range(emb.shape[1])], index=struct.index, dtype=np.float32,
    )
    return pd.concat([struct, emb_df], axis=1)
