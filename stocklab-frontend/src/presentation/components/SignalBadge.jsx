import { useState, useEffect } from 'react';
import { signalAPI } from '@/infrastructure/repositories/api';
import './SignalBadge.css';

const SIGNAL_META = {
  BUY: {
    label: 'MUA (BUY)',
    shortLabel: 'TÍN HIỆU MUA',
    cls: 'sig-buy',
    barColor: '#16a34a',
  },
  SELL: {
    label: 'BÁN (SELL)',
    shortLabel: 'TÍN HIỆU BÁN',
    cls: 'sig-sell',
    barColor: '#dc2626',
  },
  HOLD: {
    label: 'NẮM GIỮ (HOLD)',
    shortLabel: 'THEO DÕI / GIỮ',
    cls: 'sig-hold',
    barColor: '#d97706',
  },
};

/**
 * [P3-14] SignalBadge — Hiển thị tín hiệu dự báo AI/ML (BUY / SELL / HOLD),
 * thanh độ tin cậy (confidence bar), phân bổ xác suất và tooltip lý do kỹ thuật.
 *
 * Có thể truyền sẵn prop `signalData` hoặc chỉ cần truyền `ticker` để component tự tải.
 */
export default function SignalBadge({
  ticker,
  signalData: externalSignalData = null,
  variant = 'inline', // 'inline' | 'card' | 'compact'
  showReasons = true,
}) {
  const [data, setData] = useState(externalSignalData);
  const [loading, setLoading] = useState(!externalSignalData && Boolean(ticker));
  const [showTooltip, setShowTooltip] = useState(false);

  useEffect(() => {
    if (externalSignalData) {
      setData(externalSignalData);
      setLoading(false);
      return;
    }
    if (!ticker || ticker.toUpperCase() === 'SLP') {
      setData(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    signalAPI
      .getByTicker(ticker)
      .then((res) => {
        if (cancelled) return;
        const payload = res.data?.data || res.data;
        if (payload && payload.signal) {
          setData(payload);
        }
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, externalSignalData]);

  if (loading) {
    return (
      <div className={`signal-badge-skeleton variant-${variant}`}>
        <span className="sig-dot-pulse" />
        <span>AI đang phân tích...</span>
      </div>
    );
  }

  if (!data || !data.signal) return null;

  const sigKey = data.signal.toUpperCase();
  const meta = SIGNAL_META[sigKey] || SIGNAL_META.HOLD;
  const confPct = Math.round((Number(data.confidence) || 0.5) * 100);
  const probs = data.probabilities || {};
  const buyPct = Math.round((Number(probs.BUY) || 0) * 100);
  const holdPct = Math.round((Number(probs.HOLD) || 0) * 100);
  const sellPct = Math.round((Number(probs.SELL) || 0) * 100);
  const reasons = Array.isArray(data.reasons) ? data.reasons : [];

  if (variant === 'card') {
    return (
      <div className={`signal-card-box ${meta.cls}`}>
        <div className="signal-card-top">
          <div className="signal-card-title-group">
            <span className="signal-ai-kicker">AI QUANT SIGNAL · {data.modelVersion || 'v1'}</span>
            <div className="signal-card-main-row">
              <span className={`signal-pill-badge ${meta.cls}`}>{meta.label}</span>
              <span className="signal-conf-number mono-num">{confPct}% độ tin cậy</span>
            </div>
          </div>
          <div className="signal-prob-mini">
            <span className="prob-tag buy">M: {buyPct}%</span>
            <span className="prob-tag hold">G: {holdPct}%</span>
            <span className="prob-tag sell">B: {sellPct}%</span>
          </div>
        </div>

        <div className="signal-conf-bar-track">
          <div
            className="signal-conf-bar-fill"
            style={{ width: `${confPct}%`, backgroundColor: meta.barColor }}
          />
        </div>

        {showReasons && reasons.length > 0 && (
          <ul className="signal-card-reasons">
            {reasons.map((r, idx) => (
              <li key={idx}>{r}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div
      className={`signal-badge-wrap variant-${variant}`}
      onMouseEnter={() => setShowTooltip(true)}
      onMouseLeave={() => setShowTooltip(false)}
    >
      <div className={`signal-badge-chip ${meta.cls}`}>
        <span className="sig-chip-tag">AI</span>
        <span className="sig-chip-action">{meta.shortLabel}</span>
        <span className="sig-chip-conf mono-num">{confPct}%</span>
      </div>

      {/* Confidence mini bar */}
      <div className="signal-inline-bar">
        <div
          className="signal-inline-bar-fill"
          style={{ width: `${confPct}%`, backgroundColor: meta.barColor }}
        />
      </div>

      {/* Hover Tooltip with probabilities & reasons */}
      {showTooltip && (
        <div className="signal-tooltip-popover fade-in">
          <div className="sig-tt-header">
            <span className="sig-tt-symbol">Tín hiệu AI: {data.symbol || ticker}</span>
            <span className={`sig-tt-pill ${meta.cls}`}>{meta.label}</span>
          </div>

          <div className="sig-tt-probs">
            <div className="sig-tt-prob-row">
              <span>Xác suất MUA</span>
              <div className="sig-tt-bar-wrap">
                <div className="sig-tt-bar buy" style={{ width: `${buyPct}%` }} />
              </div>
              <strong className="mono-num">{buyPct}%</strong>
            </div>
            <div className="sig-tt-prob-row">
              <span>Xác suất GIỮ</span>
              <div className="sig-tt-bar-wrap">
                <div className="sig-tt-bar hold" style={{ width: `${holdPct}%` }} />
              </div>
              <strong className="mono-num">{holdPct}%</strong>
            </div>
            <div className="sig-tt-prob-row">
              <span>Xác suất BÁN</span>
              <div className="sig-tt-bar-wrap">
                <div className="sig-tt-bar sell" style={{ width: `${sellPct}%` }} />
              </div>
              <strong className="mono-num">{sellPct}%</strong>
            </div>
          </div>

          {reasons.length > 0 && (
            <div className="sig-tt-reasons">
              <div className="sig-tt-reasons-title">Luận điểm kỹ thuật:</div>
              <ul>
                {reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="sig-tt-footer">
            Model: {data.modelVersion || 'xgboost-v1'} · Ngày: {data.tradingDate || 'Hôm nay'}
          </div>
        </div>
      )}
    </div>
  );
}
