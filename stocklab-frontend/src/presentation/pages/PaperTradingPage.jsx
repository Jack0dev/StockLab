import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { autoTradingAPI } from '@/infrastructure/repositories/api';
import './PaperTradingPage.css';

/**
 * [P4-04 / P4-08] PaperTradingPage — Trang quản trị AI Auto Paper Trading & Risk Engine Dashboard:
 * - Hiển thị NAV giả lập, Drawdown %, Win Rate, Tiền mặt khả dụng, Equity Curve.
 * - Hiển thị trạng thái 6 quy tắc Risk Engine, danh sách mã đang Cooldown (10 phút) và Nhật ký kiểm duyệt (risk_logs).
 * - Hiển thị danh sách lệnh Paper Trades (OPEN & CLOSED) với nút đóng vị thế.
 * - Hiển thị bảng Feedback Loop 5 ngày (signal_outcomes) và nút kích hoạt Retrain Model.
 */
export default function PaperTradingPage() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('TRADES'); // 'TRADES' | 'RISK_LOGS' | 'FEEDBACK'
  const [bannerMsg, setBannerMsg] = useState(null);

  const fetchDashboard = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await autoTradingAPI.getDashboard();
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (err) {
      console.error('Lỗi tải dữ liệu Paper Trading & Risk Engine:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard(true);
    const iv = setInterval(() => fetchDashboard(false), 10000);
    return () => clearInterval(iv);
  }, [fetchDashboard]);

  const handleRunCycle = async () => {
    setActionLoading(true);
    setBannerMsg(null);
    try {
      const res = await autoTradingAPI.runCycle();
      if (res.data?.success) {
        const s = res.data.data;
        setBannerMsg({
          type: 'success',
          text: `Đã quét ${s.evaluatedSignals} tín hiệu AI: Khớp ${s.executedBuys} lệnh MUA, ${s.executedSells} lệnh BÁN · Risk Engine chặn ${s.rejectedByRiskEngine} lệnh.`,
        });
        await fetchDashboard(false);
      }
    } catch (err) {
      setBannerMsg({ type: 'error', text: err.apiMessage || 'Không thể chạy chu kỳ Auto Trading.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleBot = async () => {
    try {
      const res = await autoTradingAPI.toggleBot();
      if (res.data?.success) {
        setBannerMsg({ type: 'info', text: res.data.message });
        await fetchDashboard(false);
      }
    } catch {}
  };

  const handleClosePosition = async (id, symbol) => {
    try {
      const res = await autoTradingAPI.closePosition(id);
      if (res.data?.success) {
        setBannerMsg({ type: 'success', text: `Đã đóng vị thế giả lập ${symbol} (#${id}) theo giá thị trường.` });
        await fetchDashboard(false);
      }
    } catch (err) {
      setBannerMsg({ type: 'error', text: err.apiMessage || 'Lỗi khi đóng vị thế.' });
    }
  };

  const handleEvaluateFeedback = async () => {
    setActionLoading(true);
    try {
      const res = await autoTradingAPI.evaluateFeedback();
      if (res.data?.success) {
        setBannerMsg({
          type: 'success',
          text: `Đã đánh giá actual_return_5d cho các tín hiệu AI (Tổng số mẫu: ${res.data.data?.totalOutcomes || 0}).`,
        });
        await fetchDashboard(false);
        setActiveTab('FEEDBACK');
      }
    } catch {
      setBannerMsg({ type: 'error', text: 'Không thể đánh giá Feedback Loop.' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleTriggerRetrain = async () => {
    setActionLoading(true);
    try {
      const res = await autoTradingAPI.triggerRetrain();
      if (res.data?.success) {
        setBannerMsg({ type: 'info', text: res.data.message });
      }
    } catch {
      setBannerMsg({ type: 'error', text: 'Lỗi khi gọi pipeline Retrain.' });
    } finally {
      setActionLoading(false);
    }
  };

  const fmtVND = (n) =>
    n != null ? new Intl.NumberFormat('vi-VN').format(Math.round(Number(n))) : '0';

  const fmtTime = (t) => {
    if (!t) return '—';
    return new Date(t).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  };

  if (loading && !data) {
    return (
      <div className="pt-page">
        <div className="pt-loading">
          <div className="spinner" />
          <span>Đang tải hệ thống Risk Engine & AI Paper Trading...</span>
        </div>
      </div>
    );
  }

  const nav = Number(data?.nav || 100000000);
  const initialCap = Number(data?.initialCapital || 100000000);
  const cash = Number(data?.cashAvailable || 0);
  const posVal = Number(data?.openPositionsValue || 0);
  const totalPnl = Number(data?.totalPnl || 0);
  const totalRetPct = Number(data?.totalReturnPercent || 0);
  const drawdownPct = Number(data?.drawdownPercent || 0);
  const winRate = Number(data?.winRate || 0);
  const trades = data?.trades || [];
  const riskLogs = data?.riskLogs || [];
  const cooldowns = data?.activeCooldowns || [];
  const outcomes = data?.signalOutcomes || [];
  const equityCurve = data?.equityCurve || [];

  // Render SVG Equity Curve
  const renderEquitySvg = () => {
    if (equityCurve.length < 2) {
      return (
        <div className="pt-eq-empty">
          Bấm <strong>"Chạy chu kỳ AI ngay"</strong> để ghi nhận thêm điểm dữ liệu trên đường cong vốn (Equity Curve).
        </div>
      );
    }
    const vals = equityCurve.map((p) => Number(p.nav || initialCap));
    const minV = Math.min(...vals, initialCap * 0.98);
    const maxV = Math.max(...vals, initialCap * 1.02);
    const range = Math.max(1, maxV - minV);
    const w = 640;
    const h = 150;

    const points = vals
      .map((v, idx) => {
        const x = (idx / (vals.length - 1)) * (w - 24) + 12;
        const y = h - 18 - ((v - minV) / range) * (h - 36);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="pt-equity-svg">
        <polyline
          fill="none"
          stroke={totalPnl >= 0 ? '#16a34a' : '#dc2626'}
          strokeWidth="2.5"
          points={points}
        />
        {vals.map((v, idx) => {
          const x = (idx / (vals.length - 1)) * (w - 24) + 12;
          const y = h - 18 - ((v - minV) / range) * (h - 36);
          return (
            <circle
              key={idx}
              cx={x}
              cy={y}
              r="3.5"
              fill={v >= initialCap ? '#16a34a' : '#dc2626'}
            >
              <title>{`${equityCurve[idx].time}: ${fmtVND(v)} ₫`}</title>
            </circle>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="pt-page fade-in">
      {/* Header */}
      <div className="pt-header">
        <div>
          <span className="pt-kicker">ENTERPRISE RISK ENGINE & AUTO BOT · PHASE 4</span>
          <h1 className="pt-title">AI Paper Trading & Kiểm Soát Rủi Ro</h1>
          <p className="pt-subtitle">
            Bot tự động quét tín hiệu định lượng AI mỗi 5 phút, kiểm duyệt qua 6 chốt chặn rủi ro (Risk Engine) trước khi khớp lệnh giả lập và ghi nhận vòng lặp phản hồi (Feedback Loop).
          </p>
        </div>

        <div className="pt-header-actions">
          <button
            className={`pt-bot-toggle ${data?.botEnabled ? 'on' : 'off'}`}
            onClick={handleToggleBot}
          >
            <span className="pt-status-dot" />
            {data?.botEnabled ? 'AUTO BOT: ĐANG BẬT (5 PHÚT/CHU KỲ)' : 'AUTO BOT: ĐANG TẠM DỪNG'}
          </button>

          <button
            className="pt-run-btn"
            onClick={handleRunCycle}
            disabled={actionLoading}
          >
            {actionLoading ? 'Đang thực thi...' : '⚡ Chạy chu kỳ AI ngay'}
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div className={`pt-banner ${bannerMsg.type}`}>
          <span>{bannerMsg.text}</span>
          <button onClick={() => setBannerMsg(null)}>✕</button>
        </div>
      )}

      {/* Top Metrics Cards */}
      <div className="pt-metrics-grid">
        <div className="pt-metric-card">
          <span className="pt-m-label">TỔNG TÀI SẢN GIẢ LẬP (VIRTUAL NAV)</span>
          <div className="pt-m-main mono-num">{fmtVND(nav)} ₫</div>
          <div className="pt-m-sub">
            Vốn gốc: <strong>{fmtVND(initialCap)} ₫</strong> · Đỉnh NAV: <strong>{fmtVND(data?.peakNav)} ₫</strong>
          </div>
        </div>

        <div className="pt-metric-card">
          <span className="pt-m-label">LỢI NHUẬN TỔNG (REALIZED + UNREALIZED)</span>
          <div className={`pt-m-main mono-num ${totalPnl >= 0 ? 'c-up' : 'c-down'}`}>
            {totalPnl >= 0 ? '+' : ''}
            {fmtVND(totalPnl)} ₫ ({totalRetPct >= 0 ? '+' : ''}
            {totalRetPct.toFixed(2)}%)
          </div>
          <div className="pt-m-sub">
            Tiền mặt khả dụng: <strong>{fmtVND(cash)} ₫</strong> · Giá trị CP: <strong>{fmtVND(posVal)} ₫</strong>
          </div>
        </div>

        <div className="pt-metric-card">
          <span className="pt-m-label">SỤT GIẢM TỪ ĐỈNH (DRAWDOWN)</span>
          <div className={`pt-m-main mono-num ${drawdownPct > 15 ? 'c-down' : 'c-up'}`}>
            {drawdownPct.toFixed(2)}% / 20.00%
          </div>
          <div className="pt-dd-bar">
            <div
              className="pt-dd-fill"
              style={{
                width: `${Math.min(100, (drawdownPct / 20) * 100)}%`,
                background: drawdownPct > 15 ? '#dc2626' : '#16a34a',
              }}
            />
          </div>
        </div>

        <div className="pt-metric-card">
          <span className="pt-m-label">HIỆU SUẤT & KIỂM DUYỆT RISK ENGINE</span>
          <div className="pt-m-main mono-num">
            Win Rate: {winRate.toFixed(1)}%
          </div>
          <div className="pt-m-sub">
            Đang mở: <strong>{data?.openPositionsCount || 0}</strong> lệnh · Risk Chấp nhận:{' '}
            <strong className="c-up">{data?.riskStats?.accepted || 0}</strong> / Chặn:{' '}
            <strong className="c-down">{data?.riskStats?.rejected || 0}</strong>
          </div>
        </div>
      </div>

      {/* Middle Section: 6 Risk Rules + Equity Curve */}
      <div className="pt-middle-grid">
        {/* Left: Risk Engine 6 Rules Status */}
        <div className="pt-panel-card">
          <div className="pt-panel-head">
            <div>
              <span className="pt-panel-kicker">6 QUY TẮC BẢO VỆ VỐN</span>
              <h3>Trạng Thái Risk Engine</h3>
            </div>
            <span className="pt-badge-active">ACTIVE GUARD</span>
          </div>

          <div className="pt-rules-grid">
            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 01</span>
                <span className="pt-rule-limit mono-num">≤ 10% NAV</span>
              </div>
              <div className="pt-rule-name">Max Position Size</div>
              <div className="pt-rule-desc">Tỷ trọng 1 mã không vượt 10% tổng tài sản ({fmtVND(nav * 0.1)} ₫)</div>
            </div>

            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 02</span>
                <span className="pt-rule-limit mono-num">≤ 20% Cash</span>
              </div>
              <div className="pt-rule-name">Max Order Value</div>
              <div className="pt-rule-desc">1 lệnh đặt không vượt 20% tiền mặt khả dụng ({fmtVND(cash * 0.2)} ₫)</div>
            </div>

            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 03</span>
                <span className="pt-rule-limit c-down mono-num">-5.0%</span>
              </div>
              <div className="pt-rule-name">Auto Stop-Loss</div>
              <div className="pt-rule-desc">Tự động đóng vị thế cắt lỗ khi Unrealized P&L chạm -5%</div>
            </div>

            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 04</span>
                <span className="pt-rule-limit c-up mono-num">+10.0%</span>
              </div>
              <div className="pt-rule-name">Auto Take-Profit</div>
              <div className="pt-rule-desc">Tự động chốt lời vị thế khi Unrealized P&L đạt +10%</div>
            </div>

            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 05</span>
                <span className="pt-rule-limit mono-num">Max 20%</span>
              </div>
              <div className="pt-rule-name">Circuit Max Drawdown</div>
              <div className="pt-rule-desc">Khóa toàn bộ chiều MUA nếu NAV sụt quá 20% từ đỉnh</div>
            </div>

            <div className="pt-rule-item">
              <div className="pt-rule-top">
                <span className="pt-rule-code mono-num">RULE 06</span>
                <span className="pt-rule-limit mono-num">10 Phút</span>
              </div>
              <div className="pt-rule-name">Trade Cooldown (Redis)</div>
              <div className="pt-rule-desc">
                {cooldowns.length > 0
                  ? `Đang khóa tạm thời: ${cooldowns.map((c) => `${c.symbol} (${c.remainingSeconds}s)`).join(', ')}`
                  : 'Chống đặt lệnh lặp lại trên cùng 1 mã trong 10 phút'}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Equity Curve */}
        <div className="pt-panel-card">
          <div className="pt-panel-head">
            <div>
              <span className="pt-panel-kicker">BIẾN ĐỘNG TÀI SẢN RÒNG</span>
              <h3>Đường Cong Vốn (Equity Curve)</h3>
            </div>
            <span className="pt-cycle-time">
              Chu kỳ gần nhất: {data?.lastCycleTime ? fmtTime(data.lastCycleTime) : 'Vừa khởi tạo'}
            </span>
          </div>
          <div className="pt-equity-box">{renderEquitySvg()}</div>
        </div>
      </div>

      {/* Bottom Tabs: Paper Trades / Risk Logs / Feedback Loop */}
      <div className="pt-tabs-bar">
        <div className="pt-tab-buttons">
          <button
            className={`pt-tab-btn ${activeTab === 'TRADES' ? 'active' : ''}`}
            onClick={() => setActiveTab('TRADES')}
          >
            Danh Sách Lệnh Giả Lập ({trades.length})
          </button>
          <button
            className={`pt-tab-btn ${activeTab === 'RISK_LOGS' ? 'active' : ''}`}
            onClick={() => setActiveTab('RISK_LOGS')}
          >
            Nhật Ký Risk Engine ({riskLogs.length})
          </button>
          <button
            className={`pt-tab-btn ${activeTab === 'FEEDBACK' ? 'active' : ''}`}
            onClick={() => setActiveTab('FEEDBACK')}
          >
            Feedback Loop 5 Ngày ({outcomes.length})
          </button>
        </div>

        <div className="pt-feedback-actions">
          <button
            className="pt-outline-btn"
            onClick={handleEvaluateFeedback}
            disabled={actionLoading}
          >
            Đánh giá Kết quả 5 Ngày (Outcomes)
          </button>
          <button
            className="pt-outline-btn"
            onClick={handleTriggerRetrain}
            disabled={actionLoading}
          >
            Kích hoạt Retrain Model
          </button>
        </div>
      </div>

      {/* TAB 1: PAPER TRADES */}
      {activeTab === 'TRADES' && (
        <div className="pt-table-card">
          {trades.length === 0 ? (
            <div className="pt-empty">
              Chưa có lệnh Paper Trade nào. Hãy nhấn <strong>"⚡ Chạy chu kỳ AI ngay"</strong> ở góc phải để Bot quét tín hiệu và đặt lệnh!
            </div>
          ) : (
            <table className="pt-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Mã CP</th>
                  <th>Chiều</th>
                  <th>Khối lượng</th>
                  <th>Giá vào lệnh</th>
                  <th>Giá hiện tại / Đóng</th>
                  <th>Lãi / Lỗ (P&L)</th>
                  <th>Độ tin cậy AI</th>
                  <th>Cooldown</th>
                  <th>Trạng thái</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t) => {
                  const pnl = Number(t.pnl || 0);
                  const pnlPct = Number(t.pnlPercent || 0);
                  const isOpen = t.status === 'OPEN';
                  return (
                    <tr key={t.id}>
                      <td className="mono-num">#{t.id}</td>
                      <td>
                        <strong
                          className="pt-ticker-link mono-num"
                          onClick={() => navigate(`/stocks/${t.symbol}`)}
                        >
                          {t.symbol}
                        </strong>
                      </td>
                      <td>
                        <span className={`pt-side-pill ${t.side === 'BUY' ? 'buy' : 'sell'}`}>
                          {t.side === 'BUY' ? 'MUA' : 'BÁN'}
                        </span>
                      </td>
                      <td className="mono-num">{Number(t.quantity).toLocaleString('vi-VN')} CP</td>
                      <td className="mono-num">{fmtVND(t.entryPrice)} ₫</td>
                      <td className="mono-num">{fmtVND(t.currentPrice)} ₫</td>
                      <td className={`mono-num ${pnl >= 0 ? 'c-up' : 'c-down'}`} style={{ fontWeight: 700 }}>
                        {pnl >= 0 ? '+' : ''}
                        {fmtVND(pnl)} ₫ ({pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(2)}%)
                      </td>
                      <td className="mono-num">
                        {Math.round((Number(t.signalConfidence) || 0.5) * 100)}% ({t.modelVersion || 'v1'})
                      </td>
                      <td className="mono-num">
                        {t.cooldownSeconds > 0 ? (
                          <span className="pt-cd-tag">{t.cooldownSeconds}s</span>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>Sẵn sàng</span>
                        )}
                      </td>
                      <td>
                        <span className={`pt-status-tag ${isOpen ? 'open' : 'closed'}`}>
                          {isOpen ? 'ĐANG MỞ' : 'ĐÃ ĐÓNG'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {isOpen ? (
                          <button
                            className="pt-close-pos-btn"
                            onClick={() => handleClosePosition(t.id, t.symbol)}
                          >
                            Đóng vị thế
                          </button>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            {fmtTime(t.closedAt)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 2: RISK ENGINE LOGS */}
      {activeTab === 'RISK_LOGS' && (
        <div className="pt-table-card">
          {riskLogs.length === 0 ? (
            <div className="pt-empty">Chưa có bản ghi kiểm duyệt rủi ro nào.</div>
          ) : (
            <table className="pt-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Mã CP</th>
                  <th>Tín hiệu AI</th>
                  <th>Quy tắc kiểm tra (Rule)</th>
                  <th>Quyết định</th>
                  <th>Chi tiết lý do</th>
                </tr>
              </thead>
              <tbody>
                {riskLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="mono-num">{fmtTime(log.createdAt)}</td>
                    <td>
                      <strong className="mono-num">{log.symbol || '—'}</strong>
                    </td>
                    <td>
                      <span className="mono-num">{log.signalType || '—'}</span>
                    </td>
                    <td>
                      <code className="pt-rule-tag">{log.ruleName}</code>
                    </td>
                    <td>
                      <span
                        className={`pt-decision-pill ${
                          log.decision === 'ACCEPT' ? 'accept' : 'reject'
                        }`}
                      >
                        {log.decision === 'ACCEPT' ? 'CHẤP NHẬN' : 'TỪ CHỐI'}
                      </span>
                    </td>
                    <td style={{ color: '#334155', maxWidth: '480px' }}>{log.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 3: FEEDBACK LOOP OUTCOMES */}
      {activeTab === 'FEEDBACK' && (
        <div className="pt-table-card">
          {outcomes.length === 0 ? (
            <div className="pt-empty">
              Chưa có dữ liệu đối chiếu 5 ngày. Hãy nhấn nút <strong>"Đánh giá Kết quả 5 Ngày (Outcomes)"</strong> phía trên để hệ thống tính toán <code>actual_return_5d</code> từ dữ liệu lịch sử!
            </div>
          ) : (
            <table className="pt-table">
              <thead>
                <tr>
                  <th>Mã dự báo</th>
                  <th>Mã CP</th>
                  <th>Tín hiệu dự báo</th>
                  <th>Giá lúc dự báo</th>
                  <th>Giá sau 5 phiên</th>
                  <th>Tỷ suất thực tế (5D)</th>
                  <th>Nhãn thực tế</th>
                  <th>Kết quả đối chiếu</th>
                </tr>
              </thead>
              <tbody>
                {outcomes.map((o) => {
                  const retPct = (Number(o.actualReturn5d) || 0) * 100;
                  return (
                    <tr key={o.id}>
                      <td className="mono-num">#{o.predictionId}</td>
                      <td>
                        <strong className="mono-num">{o.symbol}</strong>
                      </td>
                      <td>
                        <span className="mono-num" style={{ fontWeight: 700 }}>
                          {o.predictedSignal} ({Math.round((Number(o.confidence) || 0.5) * 100)}%)
                        </span>
                      </td>
                      <td className="mono-num">{fmtVND(o.entryPrice)} ₫</td>
                      <td className="mono-num">{fmtVND(o.outcomePrice)} ₫</td>
                      <td className={`mono-num ${retPct >= 0 ? 'c-up' : 'c-down'}`} style={{ fontWeight: 700 }}>
                        {retPct >= 0 ? '+' : ''}
                        {retPct.toFixed(2)}%
                      </td>
                      <td>
                        <strong className="mono-num">{o.actualLabel}</strong>
                      </td>
                      <td>
                        <span className={`pt-decision-pill ${o.accurate ? 'accept' : 'reject'}`}>
                          {o.accurate ? 'CHÍNH XÁC' : 'LỆCH XU HƯỚNG'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
