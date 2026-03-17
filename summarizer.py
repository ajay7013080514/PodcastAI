"""
Summarization and Keyword Extraction Module
Uses KeyBERT for keyword extraction and extractive summarization via sentence scoring.
"""

import re
import math
from typing import List, Tuple
from collections import Counter

import nltk
from nltk.corpus import stopwords
from nltk.tokenize import sent_tokenize, word_tokenize

nltk.download("stopwords", quiet=True)
nltk.download("punkt", quiet=True)
nltk.download("punkt_tab", quiet=True)

STOP_WORDS = set(stopwords.words("english"))


def extract_keywords(text: str, top_n: int = 8) -> List[Tuple[str, float]]:
    """
    Extract keywords using KeyBERT (falls back to TF-IDF if unavailable).

    Returns list of (keyword, score) tuples.
    """
    if not text.strip():
        return []

    try:
        from keybert import KeyBERT
        kw_model = KeyBERT(model="all-MiniLM-L6-v2")
        keywords = kw_model.extract_keywords(
            text,
            keyphrase_ngram_range=(1, 2),
            stop_words="english",
            top_n=top_n,
            use_mmr=True,
            diversity=0.5,
        )
        return [(kw, round(score, 4)) for kw, score in keywords]
    except Exception:
        return _tfidf_keywords(text, top_n)


def _tfidf_keywords(text: str, top_n: int = 8) -> List[Tuple[str, float]]:
    """Fallback keyword extraction using TF-IDF scoring."""
    words = word_tokenize(text.lower())
    words = [w for w in words if w.isalpha() and w not in STOP_WORDS and len(w) > 3]

    if not words:
        return []

    freq = Counter(words)
    total = len(words)
    scored = [(word, count / total) for word, count in freq.most_common(top_n)]
    return scored


def summarize(text: str, num_sentences: int = 3) -> str:
    """
    Extractive summarization using sentence scoring (TF-IDF + position weighting).
    Selects the most representative sentences from the segment.
    """
    sentences = sent_tokenize(text)
    if len(sentences) <= num_sentences:
        return text

    # Score sentences by word frequency (excluding stopwords)
    words = word_tokenize(text.lower())
    word_freq = Counter(w for w in words if w.isalpha() and w not in STOP_WORDS)
    max_freq = max(word_freq.values()) if word_freq else 1

    # Normalize frequencies
    word_scores = {w: freq / max_freq for w, freq in word_freq.items()}

    sentence_scores = []
    for i, sent in enumerate(sentences):
        sent_words = word_tokenize(sent.lower())
        score = sum(word_scores.get(w, 0) for w in sent_words if w.isalpha())
        # Boost first and last sentences (often contain topic intro/conclusion)
        if i == 0:
            score *= 1.3
        elif i == len(sentences) - 1:
            score *= 1.1
        sentence_scores.append((score, i, sent))

    # Pick top sentences and restore original order
    top = sorted(sentence_scores, key=lambda x: x[0], reverse=True)[:num_sentences]
    top = sorted(top, key=lambda x: x[1])

    return " ".join(sent for _, _, sent in top)


def analyze_sentiment(text: str) -> dict:
    """
    Simple rule-based sentiment analysis.
    Returns {"label": "positive"|"negative"|"neutral", "score": float}
    """
    positive_words = {
        "good", "great", "excellent", "amazing", "wonderful", "fantastic",
        "love", "best", "happy", "positive", "success", "win", "benefit",
        "improve", "growth", "innovative", "exciting", "brilliant", "perfect",
    }
    negative_words = {
        "bad", "terrible", "awful", "horrible", "hate", "worst", "fail",
        "problem", "issue", "negative", "loss", "decline", "poor", "wrong",
        "difficult", "challenge", "concern", "risk", "danger", "crisis",
    }

    words = word_tokenize(text.lower())
    words = [w for w in words if w.isalpha()]

    pos_count = sum(1 for w in words if w in positive_words)
    neg_count = sum(1 for w in words if w in negative_words)
    total = len(words) or 1

    pos_score = pos_count / total
    neg_score = neg_count / total
    net = pos_score - neg_score

    if net > 0.01:
        label = "positive"
    elif net < -0.01:
        label = "negative"
    else:
        label = "neutral"

    return {"label": label, "score": round(net, 4)}


def generate_topic_name(keywords: List[Tuple[str, float]], summary: str = "") -> str:
    """
    Generate a clean 2–5 word topic title from top keywords.
    Falls back to first meaningful words of the summary if keywords are sparse.
    """
    # Extra stopwords to avoid in titles
    title_stops = STOP_WORDS | {
        "also", "like", "just", "really", "very", "much", "many", "well",
        "even", "still", "back", "way", "thing", "things", "going", "know",
        "think", "want", "need", "make", "made", "come", "came", "take",
        "look", "looking", "talk", "talking", "said", "say", "says",
    }

    # Collect candidate words/phrases from top keywords
    candidates = []
    for kw, score in keywords[:5]:
        parts = kw.split()
        # Accept multi-word keyphrases directly
        if len(parts) >= 2:
            clean = " ".join(w.capitalize() for w in parts if w.lower() not in title_stops)
            if clean:
                candidates.append((clean, score, len(parts)))
        else:
            w = parts[0].lower()
            if w not in title_stops and len(w) > 3:
                candidates.append((parts[0].capitalize(), score, 1))

    if not candidates and summary:
        # Fallback: grab first meaningful words from summary
        words = word_tokenize(summary)
        clean = [w.capitalize() for w in words if w.isalpha() and w.lower() not in title_stops and len(w) > 3]
        if clean:
            return " ".join(clean[:4])
        return "General Discussion"

    if not candidates:
        return "General Discussion"

    # Prefer multi-word phrases; otherwise combine top single words
    phrases = [(c, s) for c, s, n in candidates if n >= 2]
    singles = [(c, s) for c, s, n in candidates if n == 1]

    if phrases:
        # Use the highest-scoring phrase, optionally append one more keyword
        title = phrases[0][0]
        if len(title.split()) < 3 and singles:
            extra = singles[0][0]
            if extra.lower() not in title.lower():
                title = f"{title} & {extra}"
        return title[:50]  # cap length

    # Build from top single-word keywords
    words_used = []
    for word, _ in singles[:4]:
        if word.lower() not in [w.lower() for w in words_used]:
            words_used.append(word)
        if len(words_used) == 3:
            break

    return " ".join(words_used) if words_used else "General Discussion"


def enrich_segment(segment_text: str, segment_id: int) -> dict:
    """
    Full enrichment pipeline for a single topic segment.
    Returns keywords, summary, sentiment, and a generated topic name.
    """
    keywords = extract_keywords(segment_text, top_n=8)
    summary = summarize(segment_text, num_sentences=3)
    sentiment = analyze_sentiment(segment_text)
    topic_name = generate_topic_name(keywords, summary)

    return {
        "segment_id": segment_id,
        "topic_name": topic_name,
        "summary": summary,
        "keywords": [{"word": kw, "score": score} for kw, score in keywords],
        "sentiment": sentiment,
        "word_count": len(segment_text.split()),
    }
