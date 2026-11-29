import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { portfolioOptimizeAPI } from '@/infrastructure/repositories/api';
import { useQuickTrade } from '@/infrastructure/context/QuickTradeContext';
import './PortfolioOptimizePage.css';

const RISK_APPETITES = [
  {
    id: 'CONSERVATIVE',
    label: 'An Toàn (Conservative)',
    desc: 'Tối thiểu hóa phương sai (Min-Variance), ưu tiên cổ phiếu Bluechip ổn định, giới hạn tối đa 20%/mã.',
  },
  {
    id: 'MODERATE',
    label: 'Cân Bằng (Max Sharpe)',
    desc: 'Tối đa hóa chỉ số Sharpe (Lợi nhuận / Rủi ro tối ưu), phân bổ cân bằng 7 mã dẫn đầu.',
  },
  {
    id: 'AGGRESSIVE',
    label: 'Tăng Trưởng (Aggressive)',
    desc: 'Ưu tiên lợi nhuận kỳ vọng cao kết hợp tín hiệu AI BUY mạnh nhất (Black-Litterman Tilt).',
  },
];

const BAR_COLORS = ['#2563eb', '#16a34a', '#0891b2', '#7c3aed', '#d97706', '#db2777', '#4f46e5', '#0d9488'];

/**
 * [Phase 5: P5-03 / P5-04 / P5-08 / P5-09] PortfolioOptimizePage —
 * Trang Tối ưu hóa Danh mục Đầu tư Markowitz (Mean-Variance) & Đối chiếu A/B Testing (XGBoost vs LSTM vs RL).
 */
export default function PortfolioOptimizePage() {
  const navigate = useNavigate();
  const { openTrade } = useQuickTrade();

  const [riskAppetite, setRiskAppetite] = useState('MODERATE');
  const [capitalInput, setCapitalInput] = useState('100000000');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [notice, setNotice] = useState(null);

  const fetchOptimization = useCallback(async (appetite, cap) => {
    setLoading(true);
    try {
      const cleanCap = Math.max(1000000, Number(String(cap).replace(/\D/g, '')) || 100000000);
      const res = await portfolioOptimizeAPI.getOptimal(appetite, cleanCap);
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err) {
      console.error('Lỗi tối ưu hóa danh mục Markowitz:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOptimization(riskAppetite, capitalInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [riskAppetite]);

  const handleRecalculate = (e) => {
    e.preventDefault();
    fetchOptimization(riskAppetite, capitalInput);
  };

  const handleSelectChampion = async (modelName) => {
    setSwitchingModel(true);
    try {
      const res = await portfolioOptimizeAPI.selectChampionModel(modelName);
      if (res.data?.success) {
        setData((prev) => (prev ? { ...prev, abTesting: res.data.data } : prev));
        setNotice(`Đã chọn ${modelName} làm Champion Model trên Production theo tiêu chuẩn Sharpe Ratio!`);
      }
    } catch {}
    setSwitchingModel(false);
  };

  const fmtVND = (n) =>
    n != null ? new Intl.NumberFormat('vi-VN').format(Math.round(Number(n))) : '0';

  const allocations = data?.allocations || [];
  const abTesting = data?.abTesting || null;
  const models = abTesting?.models || [];

  return (
    <div className="po-page fade-in">
      {/* Header */}
      <div className="po-header">
        <div>
          <span className="po-kicker">ADVANCED AI & MARKOWITZ PORTFOLIO THEORY · PHASE 5</span>
          <h1 className="po-title">Tối Ưu Hóa Danh Mục Markowitz & A/B Model Lab</h1>
          <p className="po-subtitle">
            Phân bổ tỷ trọng vốn tối ưu theo mô hình Mean-Variance (Markowitz) kết hợp tín hiệu định lượng AI (sum = 100%, không trọng số âm) và đối chiếu hiệu suất Sharpe Ratio thực tế giữa XGBoost, LSTM-Attention và RL PPO Agent.
          </p>
        </div>
      </div>

      {notice && (
        <div className="po-notice">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)}>✕</button>
        </div>
      )}

      {/* Control Panel: Risk Appetite + Capital */}
      <div className="po-controls-card">
        <div className="po-appetite-grid">
          {RISK_APPETITES.map((r) => (
            <div
              key={r.id}
              className={`po-appetite-item ${riskAppetite === r.id ? 'active' : ''}`}
              onClick={() => setRiskAppetite(r.id)}
            >
              <div className="po-app-top">
                <span className="po-app-title">{r.label}</span>
                {riskAppetite === r.id && <span className="po-app-check">ĐANG CHỌN</span>}
              </div>
              <p className="po-app-desc">{r.desc}</p>
            </div>
          ))}
        </div>

        <form className="po-capital-form" onSubmit={handleRecalculate}>
          <div className="po-cap-field">
            <label>Nguồn vốn đầu tư dự kiến (VND)</label>
            <input
              type="number"
              min="1000000"
              step="1000000"
              value={capitalInput}
              onChange={(e) => setCapitalInput(e.target.value)}
              className="po-cap-input mono-num"
            />
          </div>
          <button type="submit" className="po-calc-btn" disabled={loading}>
            {loading ? 'Đang tính toán...' : 'Tối ưu hóa phân bổ vốn'}
          </button>
        </form>
      </div>

      {/* Top Metrics */}
      {data && (
        <>
          <div className="po-metrics-grid">
            <div className="po-metric-box">
              <span className="po-m-label">LỢI NHUẬN KỲ VỌNG NĂM (EXPECTED RETURN)</span>
              <div className="po-m-val c-up mono-num">
                +{Number(data.expectedAnnualReturnPercent || 0).toFixed(2)}% / năm
              </div>
              <span className="po-m-sub">
                Lãi suất phi rủi ro tham chiếu: {Number(data.riskFreeRatePercent || 4.5).toFixed(1)}%/năm
              </span>
            </div>

            <div className="po-metric-box">
              <span className="po-m-label">ĐỘ BIẾN ĐỘNG DANH MỤC (ANNUAL VOLATILITY)</span>
              <div className="po-m-val mono-num">
                {Number(data.expectedVolatilityPercent || 0).toFixed(2)}%
              </div>
              <span className="po-m-sub">Đã giảm thiểu rủi ro tương quan chéo giữa các ngành</span>
            </div>

            <div className="po-metric-box">
              <span className="po-m-label">CHỈ SỐ SHARPE DANH MỤC (SHARPE RATIO)</span>
              <div className="po-m-val text-blue mono-num">
                {Number(data.sharpeRatio || 0).toFixed(2)}
              </div>
              <span className="po-m-sub">Tỷ số Lợi nhuận vượt trội trên mỗi đơn vị rủi ro</span>
            </div>

            <div className="po-metric-box">
              <span className="po-m-label">TỔNG TỶ TRỌNG PHÂN BỔ (LONG-ONLY)</span>
              <div className="po-m-val mono-num">
                {Number(data.totalWeightPercent || 100).toFixed(0)}% ({data.selectedCount} mã)
              </div>
              <span className="po-m-sub">
                Vốn phân bổ: <strong>{fmtVND(data.investmentCapital)} ₫</strong> (Không trọng số âm)
              </span>
            </div>
          </div>

          {/* Stacked Allocation Visual Bar */}
          <div className="po-stack-card">
            <div className="po-stack-head">
              <h3>Cơ Cấu Tỷ Trọng Danh Mục Tối Ưu (100.00%)</h3>
              <span className="mono-num" style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Khẩu vị: <strong>{data.riskAppetite}</strong>
              </span>
            </div>

            <div className="po-stacked-bar">
              {allocations.map((a, idx) => (
                <div
                  key={a.symbol}
                  className="po-stack-seg"
                  style={{
                    width: `${a.weightPercent}%`,
                    backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                  }}
                  title={`${a.symbol}: ${a.weightPercent}% (${fmtVND(a.allocatedAmount)} ₫)`}
                />
              ))}
            </div>

            <div className="po-stack-legend">
              {allocations.map((a, idx) => (
                <div key={a.symbol} className="po-legend-item">
                  <span
                    className="po-legend-dot"
                    style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }}
                  />
                  <strong className="mono-num">{a.symbol}</strong>
                  <span className="mono-num">{a.weightPercent}%</span>
                </div>
              ))}
            </div>
          </div>

          {/* Optimal Allocation Table */}
          <div className="po-table-card">
            <div className="po-table-header">
              <div>
                <span className="po-panel-kicker">MARKOWITZ MEAN-VARIANCE ALLOCATION</span>
                <h3>Chi Tiết Phân Bổ Vốn & Khối Lượng Khuyến Nghị</h3>
              </div>
            </div>

            <table className="po-table">
              <thead>
                <tr>
                  <th>Mã CP</th>
                  <th>Giá hiện tại</th>
                  <th>Tín hiệu AI</th>
                  <th>Tỷ trọng tối ưu</th>
                  <th>Số tiền phân bổ</th>
                  <th>KL khuyến nghị</th>
                  <th>Lợi nhuận kỳ vọng</th>
                  <th>Độ biến động</th>
                  <th style={{ textAlign: 'right' }}>Đặt lệnh</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map((item, idx) => {
                  const sigCls =
                    item.aiSignal === 'BUY'
                      ? 'sig-buy'
                      : item.aiSignal === 'SELL'
                      ? 'sig-sell'
                      : 'sig-hold';
                  return (
                    <tr key={item.symbol}>
                      <td>
                        <div
                          className="po-stock-cell"
                          onClick={() => navigate(`/stocks/${item.symbol}`)}
                        >
                          <div className="po-sym-row">
                            <span
                              className="po-color-bar"
                              style={{ backgroundColor: BAR_COLORS[idx % BAR_COLORS.length] }}
                            />
                            <strong className="mono-num">{item.symbol}</strong>
                            <span className="po-exch">{item.exchange}</span>
                          </div>
                          <span className="po-comp">{item.companyName}</span>
                        </div>
                      </td>
                      <td className="mono-num">{fmtVND(item.currentPrice)} ₫</td>
                      <td>
                        <span className={`po-sig-pill ${sigCls}`}>
                          {item.aiSignal} ({item.aiConfidence}%)
                        </span>
                      </td>
                      <td>
                        <div className="po-weight-cell">
                          <strong className="mono-num">{item.weightPercent}%</strong>
                          <div className="po-w-track">
                            <div
                              className="po-w-fill"
                              style={{
                                width: `${Math.min(100, item.weightPercent * 3.2)}%`,
                                backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="mono-num" style={{ fontWeight: 700 }}>
                        {fmtVND(item.allocatedAmount)} ₫
                      </td>
                      <td className="mono-num">{Number(item.recommendedShares).toLocaleString('vi-VN')} CP</td>
                      <td className="mono-num c-up">+{item.expectedAnnualReturnPercent}%/năm</td>
                      <td className="mono-num">{item.annualVolatilityPercent}%</td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          className="po-trade-btn"
                          onClick={() => openTrade(item.symbol)}
                        >
                          Mua {item.symbol}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* [P5-01..07] Advanced AI A/B Testing Arena: XGBoost vs LSTM-Attention vs RL PPO */}
          {abTesting && (
            <div className="po-ab-card">
              <div className="po-ab-header">
                <div>
                  <span className="po-panel-kicker">ADVANCED AI MODEL BENCHMARK · P5-01 → P5-07</span>
                  <h3>A/B Testing Framework: XGBoost vs LSTM-Attention vs RL PPO Agent</h3>
                  <p className="po-ab-sub">
                    Tiêu chí chọn Champion Model trên Production: <strong>{abTesting.selectionCriterion}</strong> (Không chọn theo F1-Score đơn thuần).
                  </p>
                </div>
                <div className="po-champion-chip">
                  <span>CHAMPION HIỆN TẠI:</span>
                  <strong>{abTesting.activeChampionModel}</strong>
                </div>
              </div>

              <div className="po-ab-grid">
                {models.map((m) => (
                  <div
                    key={m.id}
                    className={`po-model-card ${m.isChampion ? 'champion' : ''}`}
                  >
                    <div className="po-mc-top">
                      <div>
                        <span className="po-mc-name">{m.name}</span>
                        <span className="po-mc-type">{m.type}</span>
                      </div>
                      {m.isChampion && <span className="po-mc-badge">PRODUCTION CHAMPION</span>}
                    </div>

                    <div className="po-mc-metrics">
                      <div className="po-mcm-item">
                        <span>Out-of-Sample Sharpe</span>
                        <strong className={m.sharpeRatio > 0 ? 'c-up mono-num' : 'c-down mono-num'}>
                          {Number(m.sharpeRatio).toFixed(2)}
                        </strong>
                      </div>
                      <div className="po-mcm-item">
                        <span>Win Rate</span>
                        <strong className="mono-num">{m.winRatePercent}%</strong>
                      </div>
                      <div className="po-mcm-item">
                        <span>Lợi nhuận TB / Lệnh</span>
                        <strong className={m.avgReturnPerTradePercent >= 0 ? 'c-up mono-num' : 'c-down mono-num'}>
                          {m.avgReturnPerTradePercent >= 0 ? '+' : ''}
                          {m.avgReturnPerTradePercent}%
                        </strong>
                      </div>
                      <div className="po-mcm-item">
                        <span>Max Drawdown</span>
                        <strong className="c-down mono-num">-{m.maxDrawdownPercent}%</strong>
                      </div>
                      <div className="po-mcm-item">
                        <span>F1 Macro Score</span>
                        <strong className="mono-num">{Number(m.f1Macro).toFixed(2)}</strong>
                      </div>
                      <div className="po-mcm-item">
                        <span>Độ trễ suy luận</span>
                        <strong className="mono-num">{m.latencyMs} ms</strong>
                      </div>
                    </div>

                    <button
                      className={`po-select-model-btn ${m.isChampion ? 'active' : ''}`}
                      disabled={m.isChampion || switchingModel}
                      onClick={() => handleSelectChampion(m.name)}
                    >
                      {m.isChampion ? '✓ Đang kích hoạt trên Production' : 'Kích hoạt làm Champion Model'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
