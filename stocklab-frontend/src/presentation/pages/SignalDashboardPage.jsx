import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { signalAPI } from '@/infrastructure/repositories/api';
import { useQuickTrade } from '@/infrastructure/context/QuickTradeContext';
import './SignalDashboardPage.css';

const FILTERS = [
  { id: 'ALL', label: 'Tất cả tín hiệu' },
  { id: 'BUY', label: 'Khuyến nghị MUA' },
  { id: 'HOLD', label: 'Theo dõi / NẮM GIỮ' },
  { id: 'SELL', label: 'Khuyến nghị BÁN' },
];

/**
 * [P3-17] SignalDashboardPage — Trang tổng hợp Tín hiệu Định lượng AI/ML (/signals).
 */
export default function SignalDashboardPage() {
  const navigate = useNavigate();
  const { openTrade } = useQuickTrade();

  const [signals, setSignals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('confidence_desc');

  const fetchSignals = async () => {
    setLoading(true);
    try {
      const res = await signalAPI.getAll();
      const list = res.data?.data || res.data || [];
      setSignals(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error('Lỗi tải danh sách tín hiệu AI:', err);
      setSignals([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSignals();
  }, []);

  const stats = useMemo(() => {
    const total = signals.length;
    const buy = signals.filter((s) => s.signal === 'BUY').length;
    const hold = signals.filter((s) => s.signal === 'HOLD').length;
    const sell = signals.filter((s) => s.signal === 'SELL').length;
    const avgConf =
      total > 0
        ? Math.round(
            (signals.reduce((acc, s) => acc + (Number(s.confidence) || 0), 0) / total) * 100
          )
        : 0;
    return { total, buy, hold, sell, avgConf };
  }, [signals]);

  const filteredSignals = useMemo(() => {
    return signals
      .filter((s) => {
        if (activeFilter !== 'ALL' && s.signal !== activeFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const matchSym = s.symbol?.toLowerCase().includes(q);
          const matchName = s.companyName?.toLowerCase().includes(q);
          if (!matchSym && !matchName) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'confidence_desc') {
          return (Number(b.confidence) || 0) - (Number(a.confidence) || 0);
        }
        if (sortBy === 'change_desc') {
          return (Number(b.changePercent) || 0) - (Number(a.changePercent) || 0);
        }
        return (a.symbol || '').localeCompare(b.symbol || '');
      });
  }, [signals, activeFilter, search, sortBy]);

  const fmtVND = (n) =>
    n != null ? new Intl.NumberFormat('vi-VN').format(Math.round(Number(n))) : '—';

  return (
    <div className="sig-dashboard-page fade-in">
      {/* Header */}
      <div className="sig-dash-header">
        <div>
          <span className="sig-dash-kicker">AI QUANTITATIVE RESEARCH · PHASE 3</span>
          <h1 className="sig-dash-title">Bảng Tín Hiệu Định Lượng AI</h1>
          <p className="sig-dash-subtitle">
            Hệ thống đánh giá xác suất xu hướng ngắn hạn (5 phiên) dựa trên 17 chỉ báo kỹ thuật (RSI, MACD, Bollinger Bands, SMA/EMA, ATR & Momentum).
          </p>
        </div>
        <div className="sig-dash-actions">
          <button className="sig-refresh-btn" onClick={fetchSignals} disabled={loading}>
            {loading ? 'Đang đồng bộ...' : 'Làm mới tín hiệu ↻'}
          </button>
        </div>
      </div>

      {/* Summary Filter Cards */}
      <div className="sig-summary-grid">
        <div
          className={`sig-stat-card ${activeFilter === 'ALL' ? 'active' : ''}`}
          onClick={() => setActiveFilter('ALL')}
        >
          <span className="sig-stat-label">TỔNG MÃ GIÁM SÁT</span>
          <div className="sig-stat-val-row">
            <span className="sig-stat-number mono-num">{stats.total}</span>
            <span className="sig-stat-tag">Độ tin cậy TB: {stats.avgConf}%</span>
          </div>
        </div>

        <div
          className={`sig-stat-card card-buy ${activeFilter === 'BUY' ? 'active' : ''}`}
          onClick={() => setActiveFilter('BUY')}
        >
          <span className="sig-stat-label">KHUYẾN NGHỊ MUA (BUY)</span>
          <div className="sig-stat-val-row">
            <span className="sig-stat-number text-buy mono-num">{stats.buy}</span>
            <span className="sig-stat-tag tag-buy">Xu hướng tích cực</span>
          </div>
        </div>

        <div
          className={`sig-stat-card card-hold ${activeFilter === 'HOLD' ? 'active' : ''}`}
          onClick={() => setActiveFilter('HOLD')}
        >
          <span className="sig-stat-label">THEO DÕI / GIỮ (HOLD)</span>
          <div className="sig-stat-val-row">
            <span className="sig-stat-number text-hold mono-num">{stats.hold}</span>
            <span className="sig-stat-tag tag-hold">Biên độ tích lũy</span>
          </div>
        </div>

        <div
          className={`sig-stat-card card-sell ${activeFilter === 'SELL' ? 'active' : ''}`}
          onClick={() => setActiveFilter('SELL')}
        >
          <span className="sig-stat-label">KHUYẾN NGHỊ BÁN (SELL)</span>
          <div className="sig-stat-val-row">
            <span className="sig-stat-number text-sell mono-num">{stats.sell}</span>
            <span className="sig-stat-tag tag-sell">Áp lực điều chỉnh</span>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="sig-controls-bar">
        <div className="sig-filter-tabs">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              className={`sig-filter-btn ${activeFilter === f.id ? 'active' : ''}`}
              onClick={() => setActiveFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="sig-right-controls">
          <input
            type="text"
            className="sig-search-input"
            placeholder="Tìm mã CP hoặc tên doanh nghiệp..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="sig-sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="confidence_desc">Sắp xếp: Độ tin cậy cao nhất</option>
            <option value="change_desc">Sắp xếp: Biến động giá mạnh nhất</option>
            <option value="symbol_asc">Sắp xếp: Mã A → Z</option>
          </select>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div className="sig-loading-state">
          <div className="spinner" />
          <span>Đang tổng hợp tín hiệu định lượng AI cho toàn thị trường...</span>
        </div>
      ) : filteredSignals.length === 0 ? (
        <div className="sig-empty-state">
          Không tìm thấy mã cổ phiếu nào khớp với bộ lọc hiện tại.
        </div>
      ) : (
        <div className="sig-table-card">
          <table className="sig-table">
            <thead>
              <tr>
                <th>Mã CP</th>
                <th>Giá thị trường</th>
                <th>Tín hiệu AI</th>
                <th>Độ tin cậy</th>
                <th>Phân bổ xác suất (M / G / B)</th>
                <th>Luận điểm kỹ thuật chính</th>
                <th style={{ textAlign: 'right' }}>Hành động</th>
              </tr>
            </thead>
            <tbody>
              {filteredSignals.map((item) => {
                const confPct = Math.round((Number(item.confidence) || 0.5) * 100);
                const probs = item.probabilities || {};
                const buyP = Math.round((Number(probs.BUY) || 0) * 100);
                const holdP = Math.round((Number(probs.HOLD) || 0) * 100);
                const sellP = Math.round((Number(probs.SELL) || 0) * 100);
                const isUp = Number(item.changePercent) > 0;
                const isDown = Number(item.changePercent) < 0;
                const sigCls =
                  item.signal === 'BUY'
                    ? 'sig-buy'
                    : item.signal === 'SELL'
                    ? 'sig-sell'
                    : 'sig-hold';

                return (
                  <tr key={item.symbol}>
                    <td>
                      <div
                        className="sig-stock-cell"
                        onClick={() => navigate(`/stocks/${item.symbol}`)}
                      >
                        <div className="sig-sym-line">
                          <span className="sig-sym mono-num">{item.symbol}</span>
                          {item.exchange && <span className="sig-exch">{item.exchange}</span>}
                        </div>
                        <span className="sig-comp-name">{item.companyName}</span>
                      </div>
                    </td>

                    <td>
                      <div className="sig-price-cell mono-num">
                        <span className="sig-curr-price">{fmtVND(item.currentPrice)} ₫</span>
                        <span
                          className={`sig-chg ${
                            isUp ? 'c-up' : isDown ? 'c-down' : 'c-ref'
                          }`}
                        >
                          {isUp ? '+' : ''}
                          {Number(item.changePercent || 0).toFixed(2)}%
                        </span>
                      </div>
                    </td>

                    <td>
                      <span className={`sig-action-badge ${sigCls}`}>
                        {item.signal === 'BUY'
                          ? 'MUA (BUY)'
                          : item.signal === 'SELL'
                          ? 'BÁN (SELL)'
                          : 'NẮM GIỮ'}
                      </span>
                    </td>

                    <td>
                      <div className="sig-conf-cell">
                        <span className="sig-conf-val mono-num">{confPct}%</span>
                        <div className="sig-conf-track">
                          <div
                            className={`sig-conf-fill ${sigCls}`}
                            style={{ width: `${confPct}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className="sig-prob-stack">
                        <div className="sig-prob-bar-multi">
                          <div
                            className="p-seg buy"
                            style={{ width: `${buyP}%` }}
                            title={`Mua: ${buyP}%`}
                          />
                          <div
                            className="p-seg hold"
                            style={{ width: `${holdP}%` }}
                            title={`Giữ: ${holdP}%`}
                          />
                          <div
                            className="p-seg sell"
                            style={{ width: `${sellP}%` }}
                            title={`Bán: ${sellP}%`}
                          />
                        </div>
                        <div className="sig-prob-labels mono-num">
                          <span className="c-up">M: {buyP}%</span>
                          <span className="c-ref">G: {holdP}%</span>
                          <span className="c-down">B: {sellP}%</span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <ul className="sig-reasons-list">
                        {(item.reasons || []).map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      <div className="sig-row-btns">
                        <button
                          className="sig-btn-detail"
                          onClick={() => navigate(`/stocks/${item.symbol}`)}
                        >
                          Biểu đồ
                        </button>
                        <button
                          className={`sig-btn-trade ${sigCls}`}
                          onClick={() => openTrade(item.symbol)}
                        >
                          Đặt lệnh
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
