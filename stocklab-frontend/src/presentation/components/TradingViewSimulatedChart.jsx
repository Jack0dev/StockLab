import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  AreaSeries,
  BarSeries,
  HistogramSeries,
  LineStyle,
  CrosshairMode,
} from 'lightweight-charts';
import './TradingViewSimulatedChart.css';

const RANGES = ['1d', '5d', '1m', '3m', '6m', '1y', 'All'];

// Palette màu chuẩn TradingView cho công cụ vẽ kỹ thuật
export const LINE_COLORS = [
  { name: 'Xanh dương', hex: '#2563eb' },
  { name: 'Đỏ cản', hex: '#e11d48' },
  { name: 'Xanh lá hỗ trợ', hex: '#059669' },
  { name: 'Cam vàng', hex: '#f59e0b' },
  { name: 'Tím', hex: '#8b5cf6' },
  { name: 'Ngọc bích', hex: '#06b6d4' },
  { name: 'Hồng phấn', hex: '#ec4899' },
  { name: 'Than chì', hex: '#334155' },
];

// Các tỷ lệ thoái lui Fibonacci chuẩn quốc tế
export const FIBO_RATIOS = [
  { ratio: 0.0, label: '0.0%', color: '#ef4444' },
  { ratio: 0.236, label: '23.6%', color: '#f97316' },
  { ratio: 0.382, label: '38.2%', color: '#eab308' },
  { ratio: 0.5, label: '50.0%', color: '#10b981' },
  { ratio: 0.618, label: '61.8% (Vàng)', color: '#06b6d4' },
  { ratio: 0.786, label: '78.6%', color: '#8b5cf6' },
  { ratio: 1.0, label: '100.0%', color: '#3b82f6' },
];

export default function TradingViewSimulatedChart({
  stock,
  priceHistory = [],
  selectedRange = '3m',
  onRangeChange,
  fullHeight = false,
  latestTrade = null,
}) {
  const workspaceRef = useRef(null);
  const chartViewportRef = useRef(null);
  const overlaySvgRef = useRef(null);
  const chartRef = useRef(null);
  const mainSeriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const ma20SeriesRef = useRef(null);
  const ma50SeriesRef = useRef(null);
  const ema20SeriesRef = useRef(null);
  const bbUpSeriesRef = useRef(null);
  const bbMidSeriesRef = useRef(null);
  const bbLowSeriesRef = useRef(null);
  const livePriceLineRef = useRef(null);
  const lastCandleRef = useRef(null);
  const prevTickerRef = useRef(null);

  // Fast indicator maps for dynamic legend lookup
  const ma20MapRef = useRef(new Map());
  const ma50MapRef = useRef(new Map());
  const ema20MapRef = useRef(new Map());
  const bbMapRef = useRef(new Map());
  const latestIndicatorsRef = useRef({
    ma20: null,
    ma50: null,
    ema20: null,
    bb: null,
  });

  // Chart view states
  const [chartType, setChartType] = useState('candle'); // 'candle' | 'line' | 'area' | 'bar'
  const [crosshairMagnet, setCrosshairMagnet] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [livePulse, setLivePulse] = useState(false);

  // Selected indicator line for highlight & 1-click / Delete-key removal
  const [selectedIndicator, setSelectedIndicator] = useState(null); // 'ma20' | 'ma50' | 'ema20' | 'bb' | null
  const [indicatorBadgePos, setIndicatorBadgePos] = useState(null); // { x, y, price, key, label, color }
  const [magnetSnapPoint, setMagnetSnapPoint] = useState(null); // { x, y, price, time, snapLabel }

  // 🛠️ TradingView Standard Drawing Tools State
  // 'cursor' | 'hand' | 'brush' | 'hline' | 'trendline' | 'hray' | 'fibo' | 'resistance' | 'support' | 'alert' | 'measure'
  const [activeTool, setActiveTool] = useState('cursor');
  const [drawingColor, setDrawingColor] = useState('#2563eb');
  const [drawingStyle, setDrawingStyle] = useState(LineStyle.Solid);
  const [drawingWidth, setDrawingWidth] = useState(2);

  // Tool steps
  const [trendStep, setTrendStep] = useState(1);
  const [fiboStep, setFiboStep] = useState(1);
  const [measureStep, setMeasureStep] = useState(1);
  const [measureResult, setMeasureResult] = useState(null);

  // 📋 Danh sách các đường vẽ & công cụ tương tác chuyên sâu
  const [drawings, setDrawings] = useState([]);
  const drawingsRef = useRef([]);
  drawingsRef.current = drawings;

  // Selected drawing for interactive editing
  const [selectedDrawingId, setSelectedDrawingId] = useState(null);
  const [showLineInspector, setShowLineInspector] = useState(false);
  const [inspectorFilter, setInspectorFilter] = useState('all'); // 'all' | 'level' | 'trend' | 'fibo' | 'alert'

  // 🖱️ TRẠNG THÁI KÉO THẢ VẼ TRỰC TIẾP (DRAG-TO-DRAW) & NẮM KÉO DI CHUYỂN (DRAG-TO-MOVE)
  const [dragDrawPreview, setDragDrawPreview] = useState(null);
  const isDragDrawingRef = useRef(false);
  const dragDrawStartRef = useRef(null);

  // Nắm kéo đường có sẵn (2D Free Move & Endpoint Rotation)
  const [draggingLineId, setDraggingLineId] = useState(null);
  const [hoveredLineId, setHoveredLineId] = useState(null);
  const isDraggingLineRef = useRef(false);
  const draggingLineObjRef = useRef(null);
  const draggingHandleTypeRef = useRef(null); // 'line' | 'p1' | 'p2'
  const dragOriginRef = useRef(null);

  // Bút vẽ tự do (Brush Paths)
  const [brushPaths, setBrushPaths] = useState([]);
  const [currentBrushStroke, setCurrentBrushStroke] = useState(null);

  // Đồng bộ tọa độ khi pan/zoom đồ thị
  const [, setCoordTick] = useState(0);

  const [toastMsg, setToastMsg] = useState(null);
  const [showGuide, setShowGuide] = useState(false);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 3500);
  }, []);

  // 📜 Quản lý cuộn cho thanh công cụ bên trái (Left Rail Scroll & Buttons)
  const railScrollRef = useRef(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(true);

  const checkRailScroll = useCallback(() => {
    const el = railScrollRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    setCanScrollUp(scrollTop > 4);
    setCanScrollDown(scrollTop + clientHeight < scrollHeight - 6);
  }, []);

  const handleScrollRail = (direction) => {
    const el = railScrollRef.current;
    if (!el) return;
    const offset = direction === 'up' ? -110 : 110;
    el.scrollBy({ top: offset, behavior: 'smooth' });
    setTimeout(checkRailScroll, 220);
  };

  useEffect(() => {
    checkRailScroll();
    const el = railScrollRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkRailScroll, { passive: true });
    return () => el.removeEventListener('scroll', checkRailScroll);
  }, [checkRailScroll]);

  // Tool refs để click handler luôn nhận giá trị mới nhất
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const drawingColorRef = useRef(drawingColor);
  drawingColorRef.current = drawingColor;
  const drawingStyleRef = useRef(drawingStyle);
  drawingStyleRef.current = drawingStyle;
  const drawingWidthRef = useRef(drawingWidth);
  drawingWidthRef.current = drawingWidth;
  const magnetRef = useRef(crosshairMagnet);
  magnetRef.current = crosshairMagnet;

  const trendStartRef = useRef(null);
  const fiboStartRef = useRef(null);
  const measureStartRef = useRef(null);
  const sortedDataRef = useRef([]);

  // Active indicator toggles
  const [activeIndicators, setActiveIndicators] = useState({
    ma20: true,
    ma50: false,
    ema20: false,
    bb: false,
    volume: true,
  });

  // Dynamic Hover Legend state
  const [legendData, setLegendData] = useState(null);

  // Format utilities
  const fmt = (p) => (p != null ? Number(p).toLocaleString('vi-VN') : '—');
  const fmtVol = (v) => {
    if (!v) return '0';
    if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    return v.toLocaleString();
  };
  const cls = (c) => (c > 0 ? 'c-up' : c < 0 ? 'c-down' : 'c-ref');

  // Technical Calculations (Hỗ trợ tính lũy tiến từ phiên đầu tiên i = 0 để đường chỉ báo phủ kín 100% từ mép trái sang mép phải)
  const calculateSMA = (data, period) => {
    const result = [];
    for (let i = 0; i < data.length; i++) {
      const windowSize = Math.min(period, i + 1);
      let sum = 0;
      for (let j = 0; j < windowSize; j++) {
        sum += +data[i - j].close;
      }
      result.push({
        time: data[i].tradingDate,
        value: Math.round((sum / windowSize) * 100) / 100,
      });
    }
    return result;
  };

  const calculateEMA = (data, period = 20) => {
    if (!data || !data.length) return [];
    const k = 2 / (period + 1);
    const result = [];
    let ema = +data[0].close;
    result.push({ time: data[0].tradingDate, value: Math.round(ema * 100) / 100 });
    for (let i = 1; i < data.length; i++) {
      ema = (+data[i].close) * k + ema * (1 - k);
      result.push({ time: data[i].tradingDate, value: Math.round(ema * 100) / 100 });
    }
    return result;
  };

  const calculateBollingerBands = (data, period = 20, multiplier = 2) => {
    const upper = [];
    const middle = [];
    const lower = [];
    for (let i = 0; i < data.length; i++) {
      const windowSize = Math.min(period, i + 1);
      let sum = 0;
      for (let j = 0; j < windowSize; j++) {
        sum += +data[i - j].close;
      }
      const sma = sum / windowSize;
      let varianceSum = 0;
      for (let j = 0; j < windowSize; j++) {
        varianceSum += Math.pow(+data[i - j].close - sma, 2);
      }
      const stdDev = Math.sqrt(varianceSum / windowSize);
      const time = data[i].tradingDate;
      middle.push({ time, value: Math.round(sma * 100) / 100 });
      upper.push({ time, value: Math.round((sma + multiplier * stdDev) * 100) / 100 });
      lower.push({ time, value: Math.round((sma - multiplier * stdDev) * 100) / 100 });
    }
    return { upper, middle, lower };
  };

  // Helper tính toán các điểm nộ suy cho đường xu hướng
  const computeTrendPoints = (p1, p2, sortedData) => {
    if (!sortedData || !sortedData.length || !p1 || !p2) return [];
    const idx1 = sortedData.findIndex((d) => d.tradingDate === p1.time);
    const idx2 = sortedData.findIndex((d) => d.tradingDate === p2.time);
    if (idx1 === -1 || idx2 === -1) return [];
    const [minIdx, maxIdx, startP, endP] =
      idx1 <= idx2 ? [idx1, idx2, p1.price, p2.price] : [idx2, idx1, p2.price, p1.price];
    const count = maxIdx - minIdx;
    const points = [];
    for (let i = minIdx; i <= maxIdx; i++) {
      const frac = count === 0 ? 0 : (i - minIdx) / count;
      const interpPrice = startP + frac * (endP - startP);
      points.push({
        time: sortedData[i].tradingDate,
        value: Math.round(interpPrice * 100) / 100,
      });
    }
    return points;
  };

  // Helper tính các điểm cho tia ngang (Horizontal Ray)
  const computeHrayPoints = (p1, sortedData) => {
    if (!sortedData || !sortedData.length || !p1) return [];
    const idx = sortedData.findIndex((d) => d.tradingDate === p1.time);
    const slice = idx !== -1 ? sortedData.slice(idx) : sortedData;
    return slice.map((d) => ({
      time: d.tradingDate,
      value: p1.price,
    }));
  };

  // Chuyển đổi tọa độ X, Y trên Canvas sang Ngày & Giá
  const getTimeFromX = useCallback((x) => {
    if (!chartRef.current || !sortedDataRef.current.length) return null;
    const logical = chartRef.current.timeScale().coordinateToLogical(x);
    if (logical == null) return null;
    const idx = Math.max(0, Math.min(Math.round(logical), sortedDataRef.current.length - 1));
    return sortedDataRef.current[idx]?.tradingDate || null;
  }, []);

  const getPriceFromY = useCallback((y) => {
    if (!mainSeriesRef.current) return null;
    try {
      const p = mainSeriesRef.current.coordinateToPrice(y);
      return p != null && !isNaN(p) ? Math.round(p) : null;
    } catch {
      return null;
    }
  }, []);

  const getXFromTime = useCallback((time) => {
    if (!chartRef.current || !sortedDataRef.current.length || !time) return null;
    const idx = sortedDataRef.current.findIndex((d) => d.tradingDate === time);
    if (idx === -1) return null;
    try {
      return chartRef.current.timeScale().logicalToCoordinate(idx);
    } catch {
      return null;
    }
  }, []);

  const getYFromPrice = useCallback((price) => {
    if (!mainSeriesRef.current || price == null) return null;
    try {
      return mainSeriesRef.current.priceToCoordinate(price);
    } catch {
      return null;
    }
  }, []);

  // 🧲 Helper Chế độ Nam châm (Magnet Mode OHLC Snap)
  const getMagnetSnappedPoint = useCallback(
    (x, y) => {
      const time = getTimeFromX(x);
      const rawPrice = getPriceFromY(y);
      if (!magnetRef.current || !time || !sortedDataRef.current.length) {
        return { x, y, price: rawPrice, time, snapped: false, snapLabel: null };
      }

      const bar = sortedDataRef.current.find((d) => d.tradingDate === time);
      if (!bar) {
        return { x, y, price: rawPrice, time, snapped: false, snapLabel: null };
      }

      const candidates = [
        { label: 'Đỉnh (High)', price: Number(bar.high ?? bar.close) },
        { label: 'Đáy (Low)', price: Number(bar.low ?? bar.close) },
        { label: 'Đóng cửa (Close)', price: Number(bar.close) },
        { label: 'Mở cửa (Open)', price: Number(bar.open ?? bar.close) },
      ];

      let best = candidates[0];
      let minDist = Infinity;

      candidates.forEach((c) => {
        const cy = getYFromPrice(c.price);
        const dist = cy != null ? Math.abs(cy - y) : Math.abs(c.price - (rawPrice || c.price));
        if (dist < minDist) {
          minDist = dist;
          best = { ...c, y: cy };
        }
      });

      const snappedX = getXFromTime(bar.tradingDate) ?? x;
      const snappedY = best.y ?? getYFromPrice(best.price) ?? y;

      return {
        x: snappedX,
        y: snappedY,
        price: Math.round(best.price),
        time: bar.tradingDate,
        snapped: true,
        snapLabel: best.label,
      };
    },
    [getTimeFromX, getPriceFromY, getYFromPrice, getXFromTime]
  );

  // 🎯 Helper nhận diện click trực tiếp vào đường chỉ báo (MA20, MA50, EMA20, Bollinger)
  const detectIndicatorHitAt = useCallback(
    (x, y) => {
      const time = getTimeFromX(x);
      if (!time) return null;

      const checks = [];
      if (activeIndicators.ma20 && ma20MapRef.current.has(time)) {
        checks.push({
          key: 'ma20',
          label: 'MA20',
          color: '#f59e0b',
          price: ma20MapRef.current.get(time),
        });
      }
      if (activeIndicators.ma50 && ma50MapRef.current.has(time)) {
        checks.push({
          key: 'ma50',
          label: 'MA50',
          color: '#8b5cf6',
          price: ma50MapRef.current.get(time),
        });
      }
      if (activeIndicators.ema20 && ema20MapRef.current.has(time)) {
        checks.push({
          key: 'ema20',
          label: 'EMA20',
          color: '#06b6d4',
          price: ema20MapRef.current.get(time),
        });
      }
      if (activeIndicators.bb && bbMapRef.current.has(time)) {
        const b = bbMapRef.current.get(time);
        if (b) {
          checks.push(
            { key: 'bb', label: 'Bollinger (Trên)', color: '#0284c7', price: b.upper },
            { key: 'bb', label: 'Bollinger (Giữa)', color: '#64748b', price: b.middle },
            { key: 'bb', label: 'Bollinger (Dưới)', color: '#0284c7', price: b.lower }
          );
        }
      }

      let hit = null;
      let bestDist = 11; // Ngưỡng hitbox 11px từ đường chỉ báo
      checks.forEach((c) => {
        const cy = getYFromPrice(c.price);
        if (cy != null) {
          const dist = Math.abs(cy - y);
          if (dist <= bestDist) {
            bestDist = dist;
            hit = { ...c, x, y: cy };
          }
        }
      });

      return hit;
    },
    [activeIndicators, getTimeFromX, getYFromPrice]
  );

  // 📏 Điều chỉnh vùng nhìn (VisibleLogicalRange) theo khung thời gian mà vẫn giữ toàn bộ dữ liệu chỉ báo
  const applyRangeToTimeScale = useCallback((chart, range, totalBars) => {
    if (!chart || !totalBars) return;
    const ts = chart.timeScale();
    const r = (range || '3m').toLowerCase();
    if (r === 'all') {
      ts.fitContent();
      return;
    }
    const barsMap = {
      '1d': 8,
      '5d': 14,
      '1w': 14,
      '1m': 24,
      '3m': 66,
      '6m': 132,
      '1y': 252,
    };
    const count = barsMap[r] || 66;
    if (totalBars <= count) {
      ts.fitContent();
    } else {
      ts.setVisibleLogicalRange({
        from: Math.max(0, totalBars - count),
        to: totalBars - 1 + 4,
      });
    }
  }, []);

  // Helper tái tạo lại các đường vẽ khi chuyển khung thời gian hoặc kiểu biểu đồ
  const rebindDrawingsToChart = useCallback((chart, mainSeries, sortedData, currentDrawings) => {
    if (!chart || !mainSeries || !currentDrawings || !currentDrawings.length) return currentDrawings;

    return currentDrawings.map((item) => {
      try {
        if (['hline', 'resistance', 'support', 'price', 'alert'].includes(item.type)) {
          const lineRef = mainSeries.createPriceLine({
            price: Number(item.price),
            color: item.visible ? item.color : 'transparent',
            lineWidth: item.lineWidth || 1.5,
            lineStyle: item.lineStyle ?? LineStyle.Solid,
            axisLabelVisible: item.visible,
            title: item.visible ? `${item.title}: ${fmt(item.price)}` : '',
          });
          return { ...item, lineRef };
        } else if (item.type === 'trendline' && item.p1 && item.p2) {
          const points = computeTrendPoints(item.p1, item.p2, sortedData);
          if (points.length > 0) {
            const tSeries = chart.addSeries(LineSeries, {
              color: item.visible ? item.color : 'transparent',
              lineWidth: item.lineWidth || 2,
              lineStyle: item.lineStyle ?? LineStyle.Solid,
              lastValueVisible: false,
              priceLineVisible: false,
              crosshairMarkerVisible: item.visible,
              title: item.title,
            });
            tSeries.setData(points);
            return { ...item, seriesRef: tSeries };
          }
        } else if (item.type === 'hray' && item.p1) {
          const points = computeHrayPoints(item.p1, sortedData);
          if (points.length > 0) {
            const rSeries = chart.addSeries(LineSeries, {
              color: item.visible ? item.color : 'transparent',
              lineWidth: item.lineWidth || 2,
              lineStyle: item.lineStyle ?? LineStyle.Solid,
              lastValueVisible: item.visible,
              priceLineVisible: false,
              crosshairMarkerVisible: item.visible,
              title: item.title,
            });
            rSeries.setData(points);
            return { ...item, seriesRef: rSeries };
          }
        } else if (item.type === 'fibo' && item.fiboLevels) {
          const newLevels = item.fiboLevels.map((lvl) => {
            const lineRef = mainSeries.createPriceLine({
              price: lvl.price,
              color: item.visible ? lvl.color : 'transparent',
              lineWidth: 1.5,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: item.visible,
              title: item.visible ? `Fibo ${lvl.label}: ${fmt(lvl.price)}` : '',
            });
            return { ...lvl, lineRef };
          });
          return { ...item, fiboLevels: newLevels };
        }
      } catch (err) {
        console.warn('Lỗi rebind drawing item:', err);
      }
      return item;
    });
  }, []);

  // Render & Mount Chart
  const renderChart = useCallback(() => {
    if (!chartViewportRef.current || !priceHistory || !priceHistory.length) return;

    try {
      // Bảo toàn góc nhìn (VisibleLogicalRange) khi bật/tắt chỉ báo hoặc đổi kiểu đồ thị trên cùng 1 mã cổ phiếu
      let savedLogicalRange = null;
      const isSameTicker = prevTickerRef.current === stock?.ticker;
      if (chartRef.current && isSameTicker) {
        try {
          savedLogicalRange = chartRef.current.timeScale().getVisibleLogicalRange();
        } catch {}
      }

      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }

      // Ensure unique and strictly ascending tradingDate for Lightweight Charts
      const dateMap = new Map();
      priceHistory.forEach((d) => {
        if (d && d.tradingDate && d.close != null) {
          dateMap.set(d.tradingDate, { ...d });
        }
      });
      const sortedData = Array.from(dateMap.values()).sort(
        (a, b) => new Date(a.tradingDate) - new Date(b.tradingDate)
      );

      // Ensure today's candle matches current stock price & volume
      const todayStr = new Date().toISOString().split('T')[0];
      if (stock && stock.currentPrice != null) {
        if (sortedData.length > 0) {
          const lastItem = sortedData[sortedData.length - 1];
          if (lastItem.tradingDate === todayStr) {
            lastItem.close = Number(stock.currentPrice);
            if (stock.highPrice != null)
              lastItem.high = Math.max(Number(lastItem.high), Number(stock.highPrice));
            if (stock.lowPrice != null)
              lastItem.low = Math.min(Number(lastItem.low), Number(stock.lowPrice));
            if (stock.volume != null)
              lastItem.volume = Math.max(Number(lastItem.volume || 0), Number(stock.volume));
          } else if (new Date(lastItem.tradingDate) < new Date(todayStr)) {
            sortedData.push({
              tradingDate: todayStr,
              open: Number(stock.openPrice ?? stock.referencePrice ?? stock.currentPrice),
              high: Number(stock.highPrice ?? stock.currentPrice),
              low: Number(stock.lowPrice ?? stock.currentPrice),
              close: Number(stock.currentPrice),
              volume: Number(stock.volume || 0),
            });
          }
        } else {
          sortedData.push({
            tradingDate: todayStr,
            open: Number(stock.openPrice ?? stock.referencePrice ?? stock.currentPrice),
            high: Number(stock.highPrice ?? stock.currentPrice),
            low: Number(stock.lowPrice ?? stock.currentPrice),
            close: Number(stock.currentPrice),
            volume: Number(stock.volume || 0),
          });
        }
      }

      if (!sortedData.length) return;
      sortedDataRef.current = sortedData;

      const lastBar = sortedData[sortedData.length - 1];
      lastCandleRef.current = {
        time: lastBar.tradingDate,
        open: +(lastBar.open ?? lastBar.close),
        high: +(lastBar.high ?? lastBar.close),
        low: +(lastBar.low ?? lastBar.close),
        close: +lastBar.close,
        volume: Number(lastBar.volume || 0),
      };

      const container = chartViewportRef.current;
      const magnetModeConst =
        CrosshairMode.MagnetOHLC !== undefined ? CrosshairMode.MagnetOHLC : CrosshairMode.Magnet;

      const chart = createChart(container, {
        width: container.clientWidth || 600,
        height: container.clientHeight || (fullHeight ? 620 : 460),
        layout: {
          background: { color: '#ffffff' },
          textColor: '#64748b',
          fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
        },
        grid: {
          vertLines: { color: '#f1f5f9' },
          horzLines: { color: '#f1f5f9' },
        },
        crosshair: {
          mode: magnetRef.current ? magnetModeConst : CrosshairMode.Normal,
          vertLine: { color: '#94a3b8', width: 1, style: LineStyle.Dashed },
          horzLine: { color: '#94a3b8', width: 1, style: LineStyle.Dashed },
        },
        rightPriceScale: {
          borderColor: '#e2e8f0',
          scaleMargins: {
            top: 0.08,
            bottom: activeIndicators.volume ? 0.22 : 0.06,
          },
          autoScale: true,
          alignLabels: true,
        },
        timeScale: {
          borderColor: '#e2e8f0',
          timeVisible: false,
          rightOffset: 6,
          shiftVisibleRangeOnNewBar: true,
        },
      });
      chartRef.current = chart;

      // 1. Add Main Price Series based on chartType
      let mainSeries;
      if (chartType === 'line') {
        mainSeries = chart.addSeries(LineSeries, {
          color: '#2563eb',
          lineWidth: 2,
          title: 'Đường giá',
        });
        mainSeries.setData(sortedData.map((d) => ({ time: d.tradingDate, value: +d.close })));
      } else if (chartType === 'area') {
        mainSeries = chart.addSeries(AreaSeries, {
          topColor: 'rgba(37, 99, 235, 0.28)',
          bottomColor: 'rgba(37, 99, 235, 0.02)',
          lineColor: '#2563eb',
          lineWidth: 2,
          title: 'Vùng giá',
        });
        mainSeries.setData(sortedData.map((d) => ({ time: d.tradingDate, value: +d.close })));
      } else if (chartType === 'bar') {
        mainSeries = chart.addSeries(BarSeries, {
          upColor: '#059669',
          downColor: '#e11d48',
          title: 'Thanh OHLC',
        });
        mainSeries.setData(
          sortedData.map((d) => ({
            time: d.tradingDate,
            open: +(d.open ?? d.close),
            high: +(d.high ?? d.close),
            low: +(d.low ?? d.close),
            close: +d.close,
          }))
        );
      } else {
        // Default: Candlestick
        mainSeries = chart.addSeries(CandlestickSeries, {
          upColor: '#059669',
          downColor: '#e11d48',
          borderDownColor: '#e11d48',
          borderUpColor: '#059669',
          wickDownColor: '#e11d48',
          wickUpColor: '#059669',
          title: 'Nến Nhật',
        });
        mainSeries.setData(
          sortedData.map((d) => ({
            time: d.tradingDate,
            open: +(d.open ?? d.close),
            high: +(d.high ?? d.close),
            low: +(d.low ?? d.close),
            close: +d.close,
          }))
        );
      }
      mainSeriesRef.current = mainSeries;

      // 2. Add MA20 Indicator
      if (activeIndicators.ma20 && sortedData.length >= 2) {
        const period = Math.min(20, sortedData.length);
        const ma20 = calculateSMA(sortedData, period);
        ma20MapRef.current = new Map(ma20.map((m) => [m.time, m.value]));
        latestIndicatorsRef.current.ma20 = ma20.length ? ma20[ma20.length - 1].value : null;
        const ma20Series = chart.addSeries(LineSeries, {
          color: '#f59e0b',
          lineWidth: selectedIndicator === 'ma20' ? 3.5 : 1.8,
          title: 'MA20',
          crosshairMarkerVisible: true,
        });
        ma20Series.setData(ma20);
        ma20SeriesRef.current = ma20Series;
      } else {
        ma20MapRef.current = new Map();
        ma20SeriesRef.current = null;
        latestIndicatorsRef.current.ma20 = null;
      }

      // 3. Add MA50 Indicator
      if (activeIndicators.ma50 && sortedData.length >= 2) {
        const period = Math.min(50, sortedData.length);
        const ma50 = calculateSMA(sortedData, period);
        ma50MapRef.current = new Map(ma50.map((m) => [m.time, m.value]));
        latestIndicatorsRef.current.ma50 = ma50.length ? ma50[ma50.length - 1].value : null;
        const ma50Series = chart.addSeries(LineSeries, {
          color: '#8b5cf6',
          lineWidth: selectedIndicator === 'ma50' ? 3.5 : 1.8,
          title: 'MA50',
          crosshairMarkerVisible: true,
        });
        ma50Series.setData(ma50);
        ma50SeriesRef.current = ma50Series;
      } else {
        ma50MapRef.current = new Map();
        ma50SeriesRef.current = null;
        latestIndicatorsRef.current.ma50 = null;
      }

      // 4. Add EMA20 Indicator
      if (activeIndicators.ema20 && sortedData.length >= 2) {
        const period = Math.min(20, sortedData.length);
        const ema20 = calculateEMA(sortedData, period);
        ema20MapRef.current = new Map(ema20.map((m) => [m.time, m.value]));
        latestIndicatorsRef.current.ema20 = ema20.length ? ema20[ema20.length - 1].value : null;
        const ema20Series = chart.addSeries(LineSeries, {
          color: '#06b6d4',
          lineWidth: selectedIndicator === 'ema20' ? 3.5 : 1.8,
          title: 'EMA20',
          crosshairMarkerVisible: true,
        });
        ema20Series.setData(ema20);
        ema20SeriesRef.current = ema20Series;
      } else {
        ema20MapRef.current = new Map();
        ema20SeriesRef.current = null;
        latestIndicatorsRef.current.ema20 = null;
      }

      // 5. Add Bollinger Bands
      if (activeIndicators.bb && sortedData.length >= 2) {
        const period = Math.min(20, sortedData.length);
        const bb = calculateBollingerBands(sortedData, period, 2);
        const bbMap = new Map();
        for (let i = 0; i < bb.middle.length; i++) {
          bbMap.set(bb.middle[i].time, {
            upper: bb.upper[i].value,
            middle: bb.middle[i].value,
            lower: bb.lower[i].value,
          });
        }
        bbMapRef.current = bbMap;
        latestIndicatorsRef.current.bb = bb.middle.length
          ? {
              upper: bb.upper[bb.upper.length - 1].value,
              middle: bb.middle[bb.middle.length - 1].value,
              lower: bb.lower[bb.lower.length - 1].value,
            }
          : null;

        const isBbSelected = selectedIndicator === 'bb';
        const bbUp = chart.addSeries(LineSeries, {
          color: isBbSelected ? '#0284c7' : 'rgba(2, 132, 199, 0.85)',
          lineWidth: isBbSelected ? 2.8 : 1.2,
          lineStyle: LineStyle.Dashed,
          title: 'BB Trên',
          crosshairMarkerVisible: false,
        });
        bbUp.setData(bb.upper);
        bbUpSeriesRef.current = bbUp;

        const bbMid = chart.addSeries(LineSeries, {
          color: isBbSelected ? '#334155' : 'rgba(100, 116, 139, 0.7)',
          lineWidth: isBbSelected ? 2.5 : 1,
          lineStyle: LineStyle.Dotted,
          title: 'BB Giữa',
          crosshairMarkerVisible: false,
        });
        bbMid.setData(bb.middle);
        bbMidSeriesRef.current = bbMid;

        const bbLow = chart.addSeries(LineSeries, {
          color: isBbSelected ? '#0284c7' : 'rgba(2, 132, 199, 0.85)',
          lineWidth: isBbSelected ? 2.8 : 1.2,
          lineStyle: LineStyle.Dashed,
          title: 'BB Dưới',
          crosshairMarkerVisible: false,
        });
        bbLow.setData(bb.lower);
        bbLowSeriesRef.current = bbLow;
      } else {
        bbMapRef.current = new Map();
        bbUpSeriesRef.current = null;
        bbMidSeriesRef.current = null;
        bbLowSeriesRef.current = null;
        latestIndicatorsRef.current.bb = null;
      }

      // 6. Add Volume Histogram
      if (activeIndicators.volume) {
        const vs = chart.addSeries(HistogramSeries, {
          color: '#090d16',
          priceFormat: { type: 'volume' },
          priceScaleId: 'vol',
        });
        chart.priceScale('vol').applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
        });
        vs.setData(
          sortedData.map((d) => ({
            time: d.tradingDate,
            value: Number(d.volume || 0),
            color:
              +d.close >= +(d.open ?? d.close)
                ? 'rgba(5, 150, 105, 0.28)'
                : 'rgba(225, 29, 72, 0.28)',
          }))
        );
        volumeSeriesRef.current = vs;
      } else {
        volumeSeriesRef.current = null;
      }

      // 7. Add Live Market Price Line
      if (stock && stock.currentPrice != null) {
        try {
          livePriceLineRef.current = mainSeries.createPriceLine({
            price: Number(stock.currentPrice),
            color: '#2563eb',
            lineWidth: 1.5,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `Khớp: ${fmt(stock.currentPrice)}`,
          });
        } catch {}
      }

      // 8. Tái kích hoạt toàn bộ các đường vẽ kỹ thuật hiện có
      if (drawingsRef.current.length > 0) {
        const reconnected = rebindDrawingsToChart(
          chart,
          mainSeries,
          sortedData,
          drawingsRef.current
        );
        setDrawings(reconnected);
      }

      // 9. Subscribe to TimeScale changes để cập nhật tọa độ các handles trên SVG
      const timeScale = chart.timeScale();
      const onScaleChange = () => setCoordTick((v) => (v + 1) % 10000);
      timeScale.subscribeVisibleLogicalRangeChange(onScaleChange);
      timeScale.subscribeVisibleTimeRangeChange(onScaleChange);

      // 10. Subscribe to Crosshair Movement for Dynamic Legend & Magnet Snap Ring
      chart.subscribeCrosshairMove((param) => {
        if (!param || !param.time || !param.seriesData) {
          setLegendData(null);
          setMagnetSnapPoint(null);
          return;
        }
        const val = param.seriesData.get(mainSeries);
        if (!val) {
          setLegendData(null);
          return;
        }
        const time = param.time;
        const item = sortedData.find((d) => d.tradingDate === time);
        const open = item ? +(item.open ?? item.close) : val.open ?? val.value;
        const high = item ? +(item.high ?? item.close) : val.high ?? val.value;
        const low = item ? +(item.low ?? item.close) : val.low ?? val.value;
        const close = item ? +item.close : val.close ?? val.value;
        const change = open ? close - open : 0;
        const changePct = open ? ((close - open) / open) * 100 : 0;
        const volume = item ? item.volume : null;

        setLegendData({
          time,
          open,
          high,
          low,
          close,
          change,
          changePct,
          volume,
          ma20: ma20MapRef.current.get(time),
          ma50: ma50MapRef.current.get(time),
          ema20: ema20MapRef.current.get(time),
          bb: bbMapRef.current.get(time),
        });

        // Nếu đang bật Chế độ Nam châm, hiển thị vòng bắt dính OHLC ngay trên nến
        if (magnetRef.current && param.point) {
          const snapped = getMagnetSnappedPoint(param.point.x, param.point.y);
          if (snapped && snapped.snapped) {
            setMagnetSnapPoint(snapped);
          }
        } else {
          setMagnetSnapPoint(null);
        }
      });

      // 11. Subscribe to Chart Click để chọn & Highlight đường chỉ báo (MA20, MA50, EMA20, Bollinger)
      chart.subscribeClick((param) => {
        if (!param || !param.point || activeToolRef.current !== 'cursor') return;
        const hit = detectIndicatorHitAt(param.point.x, param.point.y);
        if (hit) {
          setSelectedIndicator(hit.key);
          setIndicatorBadgePos(hit);
          setSelectedDrawingId(null);
          showToast(`Đã chọn đường ${hit.label} — Click dấu ✕ hoặc nhấn phím Delete để xóa`);
        } else {
          setSelectedIndicator(null);
          setIndicatorBadgePos(null);
          setSelectedDrawingId(null);
        }
      });

      // 12. Khôi phục góc nhìn hoặc áp dụng khung thời gian selectedRange
      if (savedLogicalRange && isSameTicker) {
        try {
          chart.timeScale().setVisibleLogicalRange(savedLogicalRange);
        } catch {
          applyRangeToTimeScale(chart, selectedRange, sortedData.length);
        }
      } else {
        prevTickerRef.current = stock?.ticker;
        applyRangeToTimeScale(chart, selectedRange, sortedData.length);
      }
    } catch (err) {
      console.error('Lỗi khởi tạo biểu đồ:', err);
    }
  }, [
    priceHistory,
    chartType,
    activeIndicators,
    fullHeight,
    stock?.ticker,
    rebindDrawingsToChart,
    applyRangeToTimeScale,
    detectIndicatorHitAt,
    getMagnetSnappedPoint,
    showToast,
  ]);

  // Re-render chart when data or options change
  useEffect(() => {
    renderChart();
  }, [renderChart]);

  // Cập nhật độ dày Highlight khi chọn/bỏ chọn đường chỉ báo mà không cần dựng lại chart
  useEffect(() => {
    try {
      ma20SeriesRef.current?.applyOptions({
        lineWidth: selectedIndicator === 'ma20' ? 3.5 : 1.8,
      });
      ma50SeriesRef.current?.applyOptions({
        lineWidth: selectedIndicator === 'ma50' ? 3.5 : 1.8,
      });
      ema20SeriesRef.current?.applyOptions({
        lineWidth: selectedIndicator === 'ema20' ? 3.5 : 1.8,
      });
      const isBb = selectedIndicator === 'bb';
      bbUpSeriesRef.current?.applyOptions({
        lineWidth: isBb ? 2.8 : 1.2,
        color: isBb ? '#0284c7' : 'rgba(2, 132, 199, 0.85)',
      });
      bbMidSeriesRef.current?.applyOptions({
        lineWidth: isBb ? 2.5 : 1,
        color: isBb ? '#334155' : 'rgba(100, 116, 139, 0.7)',
      });
      bbLowSeriesRef.current?.applyOptions({
        lineWidth: isBb ? 2.8 : 1.2,
        color: isBb ? '#0284c7' : 'rgba(2, 132, 199, 0.85)',
      });
    } catch {}
  }, [selectedIndicator]);

  // Khi người dùng bấm đổi khung thời gian (1D, 5D, 1M, 3M, 6M, 1Y, ALL), zoom mượt vào vùng tương ứng
  useEffect(() => {
    if (chartRef.current && sortedDataRef.current.length > 0) {
      applyRangeToTimeScale(chartRef.current, selectedRange, sortedDataRef.current.length);
      setCoordTick((v) => (v + 1) % 10000);
    }
  }, [selectedRange, applyRangeToTimeScale]);

  // 🚀 REAL-TIME TICK HANDLER (Đồng bộ Nến/Line/Area/Bar + Volume + MA20/MA50/EMA20/Bollinger)
  useEffect(() => {
    if (!mainSeriesRef.current || !lastCandleRef.current) return;

    const newPrice = Number(latestTrade?.price ?? stock?.currentPrice);
    if (!newPrice || isNaN(newPrice)) return;

    const prev = lastCandleRef.current;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}-${String(now.getDate()).padStart(2, '0')}`;
    const addedVol = Number(latestTrade?.quantity || 0);

    let updated;
    if (prev.time < todayStr) {
      updated = {
        time: todayStr,
        open: newPrice,
        high: newPrice,
        low: newPrice,
        close: newPrice,
        volume: addedVol,
      };
    } else {
      const newHigh = Math.max(prev.high, newPrice);
      const newLow = Math.min(prev.low, newPrice);
      const newClose = newPrice;
      const newVolume = Number(stock?.volume ?? prev.volume + addedVol);

      updated = {
        time: prev.time,
        open: prev.open,
        high: newHigh,
        low: newLow,
        close: newClose,
        volume: newVolume,
      };
    }
    lastCandleRef.current = updated;

    // Đồng bộ vào sortedDataRef để tính lại các đường chỉ báo real-time
    if (sortedDataRef.current.length > 0) {
      const lastIdx = sortedDataRef.current.length - 1;
      if (sortedDataRef.current[lastIdx].tradingDate === updated.time) {
        sortedDataRef.current[lastIdx] = {
          ...sortedDataRef.current[lastIdx],
          open: updated.open,
          high: updated.high,
          low: updated.low,
          close: updated.close,
          volume: updated.volume,
        };
      } else if (sortedDataRef.current[lastIdx].tradingDate < updated.time) {
        sortedDataRef.current.push({
          tradingDate: updated.time,
          open: updated.open,
          high: updated.high,
          low: updated.low,
          close: updated.close,
          volume: updated.volume,
        });
      }
    }

    try {
      if (chartType === 'line' || chartType === 'area') {
        mainSeriesRef.current.update({
          time: updated.time,
          value: updated.close,
        });
      } else {
        mainSeriesRef.current.update({
          time: updated.time,
          open: updated.open,
          high: updated.high,
          low: updated.low,
          close: updated.close,
        });
      }
    } catch (err) {
      console.warn('Lỗi cập nhật main series tick:', err);
    }

    // Cập nhật Real-time cho MA20, MA50, EMA20, Bollinger
    const curData = sortedDataRef.current;
    if (curData.length >= 2) {
      if (activeIndicators.ma20 && ma20SeriesRef.current) {
        const ma20List = calculateSMA(curData, Math.min(20, curData.length));
        const lastMa20 = ma20List[ma20List.length - 1];
        if (lastMa20) {
          try {
            ma20SeriesRef.current.update(lastMa20);
            ma20MapRef.current.set(lastMa20.time, lastMa20.value);
            latestIndicatorsRef.current.ma20 = lastMa20.value;
          } catch {}
        }
      }
      if (activeIndicators.ma50 && ma50SeriesRef.current) {
        const ma50List = calculateSMA(curData, Math.min(50, curData.length));
        const lastMa50 = ma50List[ma50List.length - 1];
        if (lastMa50) {
          try {
            ma50SeriesRef.current.update(lastMa50);
            ma50MapRef.current.set(lastMa50.time, lastMa50.value);
            latestIndicatorsRef.current.ma50 = lastMa50.value;
          } catch {}
        }
      }
      if (activeIndicators.ema20 && ema20SeriesRef.current) {
        const ema20List = calculateEMA(curData, Math.min(20, curData.length));
        const lastEma20 = ema20List[ema20List.length - 1];
        if (lastEma20) {
          try {
            ema20SeriesRef.current.update(lastEma20);
            ema20MapRef.current.set(lastEma20.time, lastEma20.value);
            latestIndicatorsRef.current.ema20 = lastEma20.value;
          } catch {}
        }
      }
      if (activeIndicators.bb && bbUpSeriesRef.current && bbMidSeriesRef.current && bbLowSeriesRef.current) {
        const bb = calculateBollingerBands(curData, Math.min(20, curData.length), 2);
        const idx = bb.middle.length - 1;
        if (idx >= 0) {
          try {
            bbUpSeriesRef.current.update(bb.upper[idx]);
            bbMidSeriesRef.current.update(bb.middle[idx]);
            bbLowSeriesRef.current.update(bb.lower[idx]);
            const latestBb = {
              upper: bb.upper[idx].value,
              middle: bb.middle[idx].value,
              lower: bb.lower[idx].value,
            };
            bbMapRef.current.set(bb.middle[idx].time, latestBb);
            latestIndicatorsRef.current.bb = latestBb;
          } catch {}
        }
      }
    }

    if (volumeSeriesRef.current && activeIndicators.volume) {
      try {
        volumeSeriesRef.current.update({
          time: updated.time,
          value: updated.volume,
          color:
            updated.close >= updated.open
              ? 'rgba(5, 150, 105, 0.28)'
              : 'rgba(225, 29, 72, 0.28)',
        });
      } catch (err) {
        console.warn('Lỗi cập nhật volume series tick:', err);
      }
    }

    if (livePriceLineRef.current) {
      try {
        livePriceLineRef.current.applyOptions({
          price: updated.close,
          title: `Khớp: ${fmt(updated.close)}`,
        });
      } catch {}
    }

    // Kiểm tra cảnh báo giá
    drawingsRef.current.forEach((item) => {
      if (item.type === 'alert' && !item.alertTriggered && item.price) {
        const prevClose = prev.close;
        const crossed =
          (prevClose <= item.price && newPrice >= item.price) ||
          (prevClose >= item.price && newPrice <= item.price) ||
          Math.abs(newPrice - item.price) < 50;

        if (crossed) {
          item.alertTriggered = true;
          showToast(`🔔 CẢNH BÁO: Giá ${stock?.ticker || ''} vừa chạm mốc ${fmt(item.price)} đ!`);
          try {
            item.lineRef?.applyOptions({
              title: `🔔 ĐÃ CHẠM: ${fmt(item.price)}`,
              color: '#ef4444',
            });
          } catch {}
        }
      }
    });

    setLivePulse(true);
    const t = setTimeout(() => setLivePulse(false), 500);
    return () => clearTimeout(t);
  }, [
    stock?.currentPrice,
    stock?.volume,
    stock?.highPrice,
    stock?.lowPrice,
    latestTrade,
    chartType,
    activeIndicators,
    showToast,
  ]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
      }
    };
  }, []);

  // ResizeObserver for auto-fit dimensions (giữ nguyên vùng zoom hiện tại, không gọi fitContent reset)
  useEffect(() => {
    if (!chartViewportRef.current) return;
    const observer = new ResizeObserver((entries) => {
      if (!entries || !entries[0] || !chartRef.current) return;
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) {
        chartRef.current.applyOptions({ width, height });
        setCoordTick((v) => (v + 1) % 10000);
      }
    });
    observer.observe(chartViewportRef.current);
    return () => observer.disconnect();
  }, []);

  // Fullscreen change listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
      setTimeout(() => {
        if (chartRef.current) {
          setCoordTick((v) => (v + 1) % 10000);
        }
      }, 150);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Hàm xóa nhanh 1 đường chỉ báo đang chọn
  const removeIndicatorLine = useCallback(
    (indKey) => {
      if (!indKey) return;
      const names = {
        ma20: 'MA20',
        ma50: 'MA50',
        ema20: 'EMA20',
        bb: 'Bollinger Bands',
        volume: 'Khối lượng',
      };
      setActiveIndicators((prev) => ({ ...prev, [indKey]: false }));
      if (selectedIndicator === indKey) {
        setSelectedIndicator(null);
        setIndicatorBadgePos(null);
      }
      showToast(`Đã xóa đường chỉ báo ${names[indKey] || indKey}`);
    },
    [selectedIndicator, showToast]
  );

  // Phím tắt Escape (Hủy/Bỏ chọn) & Delete / Backspace (Xóa đường đang được chọn)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable;

      if (e.key === 'Escape') {
        setActiveTool('cursor');
        setShowGuide(false);
        setSelectedDrawingId(null);
        setSelectedIndicator(null);
        setIndicatorBadgePos(null);
        trendStartRef.current = null;
        fiboStartRef.current = null;
        measureStartRef.current = null;
        setTrendStep(1);
        setFiboStep(1);
        setMeasureStep(1);
        setDragDrawPreview(null);
        setCurrentBrushStroke(null);
        isDragDrawingRef.current = false;
        isDraggingLineRef.current = false;
        setDraggingLineId(null);
        return;
      }

      if (!isTyping && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (selectedDrawingId) {
          e.preventDefault();
          const item = drawingsRef.current.find((d) => d.id === selectedDrawingId);
          if (item) {
            if (item.locked) {
              showToast('⚠️ Đường này đang được khóa, vui lòng mở khóa trước khi xóa!');
              return;
            }
            if (item.lineRef && mainSeriesRef.current) {
              try {
                mainSeriesRef.current.removePriceLine(item.lineRef);
              } catch {}
            }
            if (item.seriesRef && chartRef.current) {
              try {
                chartRef.current.removeSeries(item.seriesRef);
              } catch {}
            }
            if (item.fiboLevels && mainSeriesRef.current) {
              item.fiboLevels.forEach((lvl) => {
                try {
                  mainSeriesRef.current.removePriceLine(lvl.lineRef);
                } catch {}
              });
            }
            setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
            setSelectedDrawingId(null);
            showToast(`✓ Đã xóa đường "${item.title}"`);
          }
        } else if (selectedIndicator) {
          e.preventDefault();
          removeIndicatorLine(selectedIndicator);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDrawingId, selectedIndicator, removeIndicatorLine, showToast]);

  // =========================================================================
  // 🎛️ CÁC HÀM TƯƠNG TÁC ĐƯỜNG VẼ (PRICE / COLOR / STYLE / DELETE / DUPLICATE)
  // =========================================================================

  const updateDrawingPrice = useCallback((id, newPrice) => {
    const rounded = Math.round(Number(newPrice));
    if (isNaN(rounded) || rounded <= 0) return;

    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked) return d;

        if (d.lineRef) {
          try {
            d.lineRef.applyOptions({
              price: rounded,
              title: `${d.title}: ${fmt(rounded)}`,
            });
          } catch (e) {}
        }

        if (d.type === 'trendline' && d.seriesRef && d.p1 && d.p2) {
          const delta = rounded - (d.price ?? d.p2.price);
          const newP1 = { ...d.p1, price: Math.max(10, Math.round(d.p1.price + delta)) };
          const newP2 = { ...d.p2, price: rounded };
          const newPoints = computeTrendPoints(newP1, newP2, sortedDataRef.current);
          try {
            d.seriesRef.setData(newPoints);
          } catch (e) {}
          return { ...d, price: rounded, p1: newP1, p2: newP2 };
        }

        if (d.type === 'hray' && d.seriesRef && d.p1) {
          const newP1 = { ...d.p1, price: rounded };
          const newPoints = computeHrayPoints(newP1, sortedDataRef.current);
          try {
            d.seriesRef.setData(newPoints);
          } catch (e) {}
          return { ...d, price: rounded, p1: newP1 };
        }

        if (d.type === 'fibo' && d.fiboLevels) {
          const delta = rounded - (d.price || rounded);
          const newHigh = Math.round((d.fiboHigh || rounded) + delta);
          const newLow = Math.round((d.fiboLow || rounded) + delta);
          const diff = newHigh - newLow;
          const newLevels = d.fiboLevels.map((lvl) => {
            const lvlPrice = Math.round(newLow + (1 - lvl.ratio) * diff);
            try {
              lvl.lineRef?.applyOptions({
                price: lvlPrice,
                title: d.visible ? `Fibo ${lvl.label}: ${fmt(lvlPrice)}` : '',
              });
            } catch {}
            return { ...lvl, price: lvlPrice };
          });
          return {
            ...d,
            price: rounded,
            fiboHigh: newHigh,
            fiboLow: newLow,
            fiboLevels: newLevels,
          };
        }

        return { ...d, price: rounded };
      })
    );
  }, []);

  // Cập nhật riêng điểm đầu (p1) hoặc điểm cuối (p2) của Trendline trong Line Inspector hoặc khi kéo đầu mút
  const updateTrendlinePoint = useCallback((id, pointKey, newPrice, newTime = null) => {
    const rounded = Math.round(Number(newPrice));
    if (isNaN(rounded) || rounded <= 0) return;

    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked || d.type !== 'trendline' || !d.p1 || !d.p2) return d;
        const updatedPoint = {
          time: newTime || d[pointKey].time,
          price: rounded,
        };
        const nextP1 = pointKey === 'p1' ? updatedPoint : d.p1;
        const nextP2 = pointKey === 'p2' ? updatedPoint : d.p2;
        const newPoints = computeTrendPoints(nextP1, nextP2, sortedDataRef.current);
        try {
          if (newPoints.length > 0) d.seriesRef?.setData(newPoints);
        } catch {}
        return {
          ...d,
          p1: nextP1,
          p2: nextP2,
          price: nextP2.price,
        };
      })
    );
  }, []);

  // Cập nhật biên Đỉnh / Đáy của Fibonacci trong Line Inspector
  const updateFiboBounds = useCallback((id, newHighRaw, newLowRaw) => {
    const newHigh = Math.round(Number(newHighRaw));
    const newLow = Math.round(Number(newLowRaw));
    if (isNaN(newHigh) || isNaN(newLow) || newHigh <= 0 || newLow <= 0) return;

    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked || d.type !== 'fibo' || !d.fiboLevels) return d;
        const diff = newHigh - newLow;
        const newLevels = d.fiboLevels.map((lvl) => {
          const lvlPrice = Math.round(newLow + (1 - lvl.ratio) * diff);
          try {
            lvl.lineRef?.applyOptions({
              price: lvlPrice,
              title: d.visible ? `Fibo ${lvl.label}: ${fmt(lvlPrice)}` : '',
            });
          } catch {}
          return { ...lvl, price: lvlPrice };
        });
        return {
          ...d,
          fiboHigh: newHigh,
          fiboLow: newLow,
          price: Math.round((newHigh + newLow) / 2),
          title: `Fibo (${fmt(newHigh)} - ${fmt(newLow)})`,
          fiboLevels: newLevels,
        };
      })
    );
  }, []);

  const updateDrawingColor = useCallback((id, newColor) => {
    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked) return d;
        if (d.lineRef && d.visible) {
          try {
            d.lineRef.applyOptions({ color: newColor });
          } catch (e) {}
        }
        if (d.seriesRef && d.visible) {
          try {
            d.seriesRef.applyOptions({ color: newColor });
          } catch (e) {}
        }
        if (d.fiboLevels && d.visible) {
          d.fiboLevels.forEach((lvl) => {
            try {
              lvl.lineRef?.applyOptions({ color: newColor });
            } catch (e) {}
          });
        }
        return { ...d, color: newColor };
      })
    );
  }, []);

  const updateDrawingStyle = useCallback((id, newStyle, newWidth) => {
    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked) return d;
        const style = newStyle !== undefined ? newStyle : d.lineStyle;
        const width = newWidth !== undefined ? newWidth : d.lineWidth;

        if (d.lineRef) {
          try {
            d.lineRef.applyOptions({ lineStyle: style, lineWidth: width });
          } catch (e) {}
        }
        if (d.seriesRef) {
          try {
            d.seriesRef.applyOptions({ lineStyle: style, lineWidth: width });
          } catch (e) {}
        }
        return { ...d, lineStyle: style, lineWidth: width };
      })
    );
  }, []);

  const updateDrawingTitle = useCallback((id, newTitle) => {
    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id || d.locked) return d;
        if (d.lineRef) {
          try {
            d.lineRef.applyOptions({
              title: `${newTitle}: ${fmt(d.price)}`,
            });
          } catch (e) {}
        }
        return { ...d, title: newTitle };
      })
    );
  }, []);

  const toggleDrawingVisibility = useCallback((id) => {
    setDrawings((prev) =>
      prev.map((d) => {
        if (d.id !== id) return d;
        const nextVis = !d.visible;

        if (d.lineRef) {
          try {
            d.lineRef.applyOptions({
              color: nextVis ? d.color : 'transparent',
              axisLabelVisible: nextVis,
              title: nextVis ? `${d.title}: ${fmt(d.price)}` : '',
            });
          } catch (e) {}
        }
        if (d.seriesRef) {
          try {
            d.seriesRef.applyOptions({
              color: nextVis ? d.color : 'transparent',
              crosshairMarkerVisible: nextVis,
            });
          } catch (e) {}
        }
        if (d.fiboLevels) {
          d.fiboLevels.forEach((lvl) => {
            try {
              lvl.lineRef?.applyOptions({
                color: nextVis ? lvl.color : 'transparent',
                axisLabelVisible: nextVis,
              });
            } catch (e) {}
          });
        }
        return { ...d, visible: nextVis };
      })
    );
  }, []);

  const toggleDrawingLock = useCallback(
    (id) => {
      setDrawings((prev) =>
        prev.map((d) => {
          if (d.id !== id) return d;
          const nextLock = !d.locked;
          showToast(nextLock ? `🔒 Đã khóa "${d.title}"` : `🔓 Đã mở khóa "${d.title}"`);
          return { ...d, locked: nextLock };
        })
      );
    },
    [showToast]
  );

  const deleteDrawing = useCallback(
    (id) => {
      const item = drawingsRef.current.find((d) => d.id === id);
      if (!item) return;

      if (item.locked) {
        showToast('⚠️ Đường này đang được khóa, vui lòng mở khóa trước khi xóa!');
        return;
      }

      if (item.lineRef && mainSeriesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(item.lineRef);
        } catch (e) {}
      }
      if (item.seriesRef && chartRef.current) {
        try {
          chartRef.current.removeSeries(item.seriesRef);
        } catch (e) {}
      }
      if (item.fiboLevels && mainSeriesRef.current) {
        item.fiboLevels.forEach((lvl) => {
          try {
            mainSeriesRef.current.removePriceLine(lvl.lineRef);
          } catch (e) {}
        });
      }

      setDrawings((prev) => prev.filter((d) => d.id !== id));
      if (selectedDrawingId === id) setSelectedDrawingId(null);
      showToast(`Đã xóa "${item.title}"`);
    },
    [selectedDrawingId, showToast]
  );

  const duplicateDrawing = useCallback(
    (id) => {
      const orig = drawingsRef.current.find((d) => d.id === id);
      if (!orig || !mainSeriesRef.current || !chartRef.current) return;

      const basePrice = orig.price || orig.p2?.price || orig.p1?.price || stock?.currentPrice || 10000;
      const offset = Math.round(basePrice * 0.01) || 200;
      const newId = `draw_${Date.now()}`;
      const newTitle = `${orig.title} (Bản sao)`;
      const nowTimeStr = new Date().toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      });

      if (orig.type === 'trendline' && orig.p1 && orig.p2) {
        const newP1 = { ...orig.p1, price: orig.p1.price + offset };
        const newP2 = { ...orig.p2, price: orig.p2.price + offset };
        const points = computeTrendPoints(newP1, newP2, sortedDataRef.current);
        let tSeries = null;
        if (points.length > 0) {
          try {
            tSeries = chartRef.current.addSeries(LineSeries, {
              color: orig.color,
              lineWidth: orig.lineWidth || 2,
              lineStyle: orig.lineStyle ?? LineStyle.Solid,
              lastValueVisible: false,
              priceLineVisible: false,
              crosshairMarkerVisible: true,
              title: newTitle,
            });
            tSeries.setData(points);
          } catch {}
        }
        const duplicated = {
          ...orig,
          id: newId,
          title: newTitle,
          price: newP2.price,
          p1: newP1,
          p2: newP2,
          seriesRef: tSeries,
          locked: false,
          visible: true,
          createdAt: nowTimeStr,
        };
        setDrawings((prev) => [duplicated, ...prev]);
        setSelectedDrawingId(newId);
        showToast(`✓ Đã nhân bản đường xu hướng "${orig.title}"`);
        return;
      }

      if (orig.type === 'hray' && orig.p1) {
        const newP1 = { ...orig.p1, price: orig.p1.price + offset };
        const points = computeHrayPoints(newP1, sortedDataRef.current);
        let rSeries = null;
        if (points.length > 0) {
          try {
            rSeries = chartRef.current.addSeries(LineSeries, {
              color: orig.color,
              lineWidth: orig.lineWidth || 2,
              lineStyle: orig.lineStyle ?? LineStyle.Solid,
              lastValueVisible: true,
              priceLineVisible: false,
              crosshairMarkerVisible: true,
              title: newTitle,
            });
            rSeries.setData(points);
          } catch {}
        }
        const duplicated = {
          ...orig,
          id: newId,
          title: newTitle,
          price: newP1.price,
          p1: newP1,
          seriesRef: rSeries,
          locked: false,
          visible: true,
          createdAt: nowTimeStr,
        };
        setDrawings((prev) => [duplicated, ...prev]);
        setSelectedDrawingId(newId);
        showToast(`✓ Đã nhân bản tia ngang "${orig.title}"`);
        return;
      }

      if (orig.type === 'fibo' && orig.fiboLevels) {
        const newHigh = (orig.fiboHigh || basePrice) + offset;
        const newLow = (orig.fiboLow || basePrice) + offset;
        const diff = newHigh - newLow;
        const newLevels = orig.fiboLevels.map((lvl) => {
          const lvlPrice = Math.round(newLow + (1 - lvl.ratio) * diff);
          let fLine = null;
          try {
            fLine = mainSeriesRef.current.createPriceLine({
              price: lvlPrice,
              color: lvl.color,
              lineWidth: 1.5,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: `Fibo ${lvl.label}: ${fmt(lvlPrice)}`,
            });
          } catch {}
          return { ...lvl, price: lvlPrice, lineRef: fLine };
        });
        const duplicated = {
          ...orig,
          id: newId,
          title: `Fibo (${fmt(newHigh)} - ${fmt(newLow)}) (Bản sao)`,
          price: Math.round((newHigh + newLow) / 2),
          fiboHigh: newHigh,
          fiboLow: newLow,
          fiboLevels: newLevels,
          locked: false,
          visible: true,
          createdAt: nowTimeStr,
        };
        setDrawings((prev) => [duplicated, ...prev]);
        setSelectedDrawingId(newId);
        showToast(`✓ Đã nhân bản Fibonacci "${orig.title}"`);
        return;
      }

      const newPrice = (orig.price || basePrice) + offset;
      let newLineRef = null;
      try {
        newLineRef = mainSeriesRef.current.createPriceLine({
          price: newPrice,
          color: orig.color,
          lineWidth: orig.lineWidth,
          lineStyle: orig.lineStyle,
          axisLabelVisible: true,
          title: `${newTitle}: ${fmt(newPrice)}`,
        });
      } catch (e) {}

      const duplicated = {
        ...orig,
        id: newId,
        title: newTitle,
        price: newPrice,
        lineRef: newLineRef,
        locked: false,
        visible: true,
        createdAt: nowTimeStr,
      };

      setDrawings((prev) => [duplicated, ...prev]);
      setSelectedDrawingId(newId);
      showToast(`✓ Đã nhân bản "${orig.title}" tại ${fmt(newPrice)} đ`);
    },
    [showToast, stock?.currentPrice]
  );

  const clearAllLines = useCallback(() => {
    drawingsRef.current.forEach((item) => {
      if (item.locked) return;
      if (item.lineRef && mainSeriesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(item.lineRef);
        } catch (e) {}
      }
      if (item.seriesRef && chartRef.current) {
        try {
          chartRef.current.removeSeries(item.seriesRef);
        } catch (e) {}
      }
      if (item.fiboLevels && mainSeriesRef.current) {
        item.fiboLevels.forEach((lvl) => {
          try {
            mainSeriesRef.current.removePriceLine(lvl.lineRef);
          } catch (e) {}
        });
      }
    });

    const lockedDrawings = drawingsRef.current.filter((d) => d.locked);
    setDrawings(lockedDrawings);
    setBrushPaths([]);
    setSelectedDrawingId(null);
    setMeasureResult(null);

    if (lockedDrawings.length > 0) {
      showToast(`Đã xóa các đường vẽ tự do (giữ lại ${lockedDrawings.length} đường đã khóa)`);
    } else {
      showToast('Đã xóa tất cả đường vẽ kỹ thuật');
    }
  }, [showToast]);

  // Quick Adders
  const addResistanceLine = (customPrice = null) => {
    if (!mainSeriesRef.current || !priceHistory.length) return;
    const targetPrice =
      customPrice != null
        ? Math.round(customPrice)
        : Math.round(Math.max(...priceHistory.map((d) => +d.high || +d.close)));
    const id = `draw_${Date.now()}`;
    const title = 'Kháng cự';
    const line = mainSeriesRef.current.createPriceLine({
      price: targetPrice,
      color: '#e11d48',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: `${title}: ${fmt(targetPrice)}`,
    });
    const newDrawing = {
      id,
      type: 'resistance',
      title,
      price: targetPrice,
      color: '#e11d48',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      visible: true,
      locked: false,
      lineRef: line,
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };
    setDrawings((prev) => [newDrawing, ...prev]);
    setSelectedDrawingId(id);
    showToast(`✓ Đã kẻ đường Kháng cự: ${fmt(targetPrice)} đ (click vào đường để Highlight hoặc bấm ✕ / Delete để xóa)`);
  };

  const addSupportLine = (customPrice = null) => {
    if (!mainSeriesRef.current || !priceHistory.length) return;
    const targetPrice =
      customPrice != null
        ? Math.round(customPrice)
        : Math.round(Math.min(...priceHistory.map((d) => +d.low || +d.close)));
    const id = `draw_${Date.now()}`;
    const title = 'Hỗ trợ';
    const line = mainSeriesRef.current.createPriceLine({
      price: targetPrice,
      color: '#059669',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: `${title}: ${fmt(targetPrice)}`,
    });
    const newDrawing = {
      id,
      type: 'support',
      title,
      price: targetPrice,
      color: '#059669',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      visible: true,
      locked: false,
      lineRef: line,
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };
    setDrawings((prev) => [newDrawing, ...prev]);
    setSelectedDrawingId(id);
    showToast(`✓ Đã kẻ đường Hỗ trợ: ${fmt(targetPrice)} đ (click vào đường để Highlight hoặc bấm ✕ / Delete để xóa)`);
  };

  const addCurrentPriceLine = () => {
    if (!mainSeriesRef.current || stock?.currentPrice == null) return;
    const targetPrice = Math.round(stock.currentPrice);
    const id = `draw_${Date.now()}`;
    const title = 'Giá thị trường';
    const line = mainSeriesRef.current.createPriceLine({
      price: targetPrice,
      color: '#2563eb',
      lineWidth: 1.5,
      lineStyle: LineStyle.Solid,
      axisLabelVisible: true,
      title: `${title}: ${fmt(targetPrice)}`,
    });
    const newDrawing = {
      id,
      type: 'price',
      title,
      price: targetPrice,
      color: '#2563eb',
      lineWidth: 1.5,
      lineStyle: LineStyle.Solid,
      visible: true,
      locked: false,
      lineRef: line,
      createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    };
    setDrawings((prev) => [newDrawing, ...prev]);
    setSelectedDrawingId(id);
    showToast(`✓ Đã kẻ mức Giá thị trường: ${fmt(targetPrice)} đ`);
  };

  // =========================================================================
  // 🖱️ CƠ CHẾ NẮM & KÉO THẢ VẼ TRỰC TIẾP TRÊN GIAO DIỆN (DIRECT DRAG-TO-DRAW + MAGNET SNAP)
  // =========================================================================

  const handleOverlayPointerDown = (e) => {
    if (!chartViewportRef.current || !mainSeriesRef.current) return;
    const rect = chartViewportRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;

    // Áp dụng Chế độ Nam châm (Magnet Mode OHLC Snap) nếu đang bật
    const pt = getMagnetSnappedPoint(rawX, rawY);
    const { x, y, price, time, snapped, snapLabel } = pt;
    if (price == null) return;
    if (snapped) setMagnetSnapPoint(pt);

    // 1. Chế độ Bút vẽ tự do (Brush)
    if (activeTool === 'brush') {
      e.target.setPointerCapture?.(e.pointerId);
      isDragDrawingRef.current = true;
      setCurrentBrushStroke({
        color: drawingColorRef.current,
        width: drawingWidthRef.current,
        points: [`${rawX},${rawY}`],
      });
      return;
    }

    // 2. Chế độ vẽ có kéo thả (Drag-to-Draw)
    if (activeTool !== 'cursor' && activeTool !== 'hand') {
      e.target.setPointerCapture?.(e.pointerId);
      isDragDrawingRef.current = true;
      dragDrawStartRef.current = { x, y, price, time, snapLabel };

      setDragDrawPreview({
        tool: activeTool,
        startX: x,
        startY: y,
        currentX: x,
        currentY: y,
        startPrice: price,
        currentPrice: price,
        startTime: time,
        currentTime: time,
        snapLabel,
        diff: 0,
        pct: 0,
      });
    }
  };

  const handleOverlayPointerMove = (e) => {
    if (!chartViewportRef.current || !mainSeriesRef.current) return;
    const rect = chartViewportRef.current.getBoundingClientRect();
    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;

    const pt = getMagnetSnappedPoint(rawX, rawY);
    if (pt.snapped) {
      setMagnetSnapPoint(pt);
    } else if (magnetSnapPoint) {
      setMagnetSnapPoint(null);
    }

    // Vẽ tự do theo vệt chuột
    if (isDragDrawingRef.current && activeTool === 'brush') {
      setCurrentBrushStroke((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          points: [...prev.points, `${rawX},${rawY}`],
        };
      });
      return;
    }

    // Cập nhật rubberband preview khi đang kéo chuột vẽ (có hỗ trợ Magnet Snap)
    if (isDragDrawingRef.current && dragDrawStartRef.current) {
      const start = dragDrawStartRef.current;
      const currentPrice = pt.price ?? start.price;
      const currentTime = pt.time ?? start.time;
      const diff = currentPrice - start.price;
      const pct = start.price > 0 ? (diff / start.price) * 100 : 0;

      setDragDrawPreview({
        tool: activeTool,
        startX: start.x,
        startY: start.y,
        currentX: pt.x,
        currentY: pt.y,
        startPrice: start.price,
        currentPrice,
        startTime: start.time,
        currentTime,
        snapLabel: pt.snapLabel,
        diff,
        pct,
      });
    }

    // Nắm kéo đường kẻ có sẵn trên canvas:
    // - Kéo thân đường ('line'): Di chuyển tự do 2 chiều (Trái / Phải theo trục thời gian & Lên / Xuống theo trục giá)
    // - Kéo đầu mút ('p1' hoặc 'p2'): Xoay góc nghiêng, co giãn độ dài & đổi hướng tự do 360 độ (không bị khóa song song!)
    if (isDraggingLineRef.current && draggingLineObjRef.current) {
      const lineObj = draggingLineObjRef.current;
      const handleType = draggingHandleTypeRef.current || 'line';
      const orig = dragOriginRef.current;
      const newPrice = pt.price;
      const newTime = pt.time;
      const allBars = sortedDataRef.current;
      if (newPrice == null || !allBars.length) return;

      const curLogical =
        chartRef.current?.timeScale().coordinateToLogical(rawX) ?? orig?.startLogical ?? 0;
      const deltaIdx = orig ? Math.round(curLogical - orig.startLogical) : 0;
      const deltaPrice = orig ? newPrice - orig.startPrice : 0;

      if (lineObj.type === 'trendline' && lineObj.p1 && lineObj.p2) {
        if (handleType === 'p1') {
          // Xoay & kéo tự do đầu mút P1 đến bất kỳ vị trí (Ngày, Giá) nào
          lineObj.p1 = {
            time: newTime || lineObj.p1.time,
            price: Math.max(10, newPrice),
          };
          lineObj.title = `Xu hướng (${lineObj.p1.time.slice(5)} ➔ ${lineObj.p2.time.slice(5)})`;
        } else if (handleType === 'p2') {
          // Xoay & kéo tự do đầu mút P2 đến bất kỳ vị trí (Ngày, Giá) nào
          lineObj.p2 = {
            time: newTime || lineObj.p2.time,
            price: Math.max(10, newPrice),
          };
          lineObj.price = lineObj.p2.price;
          lineObj.title = `Xu hướng (${lineObj.p1.time.slice(5)} ➔ ${lineObj.p2.time.slice(5)})`;
        } else if (orig) {
          // Kéo thân đường: Di chuyển tự do cả Trái/Phải (deltaIdx) lẫn Lên/Xuống (deltaPrice)
          const total = allBars.length;
          const span = orig.p2Idx - orig.p1Idx;
          let nextP1Idx = orig.p1Idx + deltaIdx;
          let nextP2Idx = orig.p2Idx + deltaIdx;

          if (nextP1Idx < 0) {
            nextP1Idx = 0;
            nextP2Idx = Math.min(total - 1, Math.max(0, span));
          }
          if (nextP2Idx < 0) {
            nextP2Idx = 0;
            nextP1Idx = Math.min(total - 1, Math.max(0, -span));
          }
          if (nextP1Idx >= total) {
            nextP1Idx = total - 1;
            nextP2Idx = Math.max(0, Math.min(total - 1, total - 1 + span));
          }
          if (nextP2Idx >= total) {
            nextP2Idx = total - 1;
            nextP1Idx = Math.max(0, Math.min(total - 1, total - 1 - span));
          }

          const nextP1Time = allBars[nextP1Idx]?.tradingDate || lineObj.p1.time;
          const nextP2Time = allBars[nextP2Idx]?.tradingDate || lineObj.p2.time;
          const nextP1Price = Math.max(10, Math.round(orig.p1Price + deltaPrice));
          const nextP2Price = Math.max(10, Math.round(orig.p2Price + deltaPrice));

          lineObj.p1 = { time: nextP1Time, price: nextP1Price };
          lineObj.p2 = { time: nextP2Time, price: nextP2Price };
          lineObj.price = nextP2Price;
          lineObj.title = `Xu hướng (${nextP1Time.slice(5)} ➔ ${nextP2Time.slice(5)})`;
        }

        const pts = computeTrendPoints(lineObj.p1, lineObj.p2, allBars);
        try {
          if (pts.length > 0) lineObj.seriesRef?.setData(pts);
        } catch {}
        setCoordTick((v) => (v + 1) % 10000);
      } else if (lineObj.type === 'hray' && lineObj.p1) {
        // Di chuyển tự do điểm gốc của Tia ngang cả Trái/Phải lẫn Lên/Xuống
        let nextTime = newTime || lineObj.p1.time;
        if (handleType === 'line' && orig && orig.p1Idx >= 0) {
          const clampedIdx = Math.max(0, Math.min(allBars.length - 1, orig.p1Idx + deltaIdx));
          nextTime = allBars[clampedIdx]?.tradingDate || nextTime;
        }
        lineObj.p1 = {
          time: nextTime,
          price: newPrice,
        };
        lineObj.price = newPrice;
        lineObj.title = `Tia ngang (${nextTime})`;
        const pts = computeHrayPoints(lineObj.p1, allBars);
        try {
          if (pts.length > 0) lineObj.seriesRef?.setData(pts);
        } catch {}
        setCoordTick((v) => (v + 1) % 10000);
      } else if (lineObj.type === 'fibo' && lineObj.fiboLevels) {
        // Hỗ trợ kéo từng biên Đỉnh ('p1') / Đáy ('p2') để co giãn Fibo hoặc kéo cả cụm ('line')
        if (handleType === 'p1') {
          lineObj.fiboHigh = newPrice;
        } else if (handleType === 'p2') {
          lineObj.fiboLow = newPrice;
        } else if (orig) {
          lineObj.fiboHigh = Math.round(orig.fiboHigh + deltaPrice);
          lineObj.fiboLow = Math.round(orig.fiboLow + deltaPrice);
        }
        lineObj.price = Math.round(((lineObj.fiboHigh || newPrice) + (lineObj.fiboLow || newPrice)) / 2);
        lineObj.badgeX = Math.max(120, Math.min(rawX, (chartViewportRef.current?.clientWidth || 700) - 120));
        const diff = (lineObj.fiboHigh || newPrice) - (lineObj.fiboLow || newPrice);
        lineObj.fiboLevels.forEach((lvl) => {
          const lvlPrice = Math.round((lineObj.fiboLow || newPrice) + (1 - lvl.ratio) * diff);
          lvl.price = lvlPrice;
          try {
            lvl.lineRef?.applyOptions({
              price: lvlPrice,
              title: lineObj.visible ? `Fibo ${lvl.label}: ${fmt(lvlPrice)}` : '',
            });
          } catch {}
        });
        setCoordTick((v) => (v + 1) % 10000);
      } else {
        // Đường ngang (hline, resistance, support, price, alert): di chuyển giá & trượt huy hiệu theo tay chuột X
        lineObj.price = newPrice;
        lineObj.badgeX = Math.max(
          115,
          Math.min(rawX, (chartViewportRef.current?.clientWidth || 700) - 115)
        );
        if (lineObj.lineRef) {
          try {
            lineObj.lineRef.applyOptions({
              price: newPrice,
              title: `${lineObj.title}: ${fmt(newPrice)}`,
            });
          } catch (err) {}
        }
        setCoordTick((v) => (v + 1) % 10000);
      }
    }
  };

  const handleOverlayPointerUp = (e) => {
    // 1. Kết thúc nét vẽ tự do Brush
    if (isDragDrawingRef.current && activeTool === 'brush' && currentBrushStroke) {
      setBrushPaths((prev) => [...prev, currentBrushStroke]);
      setCurrentBrushStroke(null);
      isDragDrawingRef.current = false;
      showToast('✓ Đã vẽ đường tự do thành công');
      return;
    }

    // 2. Kết thúc kéo thả tạo đường vẽ (Drag-to-Draw Release)
    if (isDragDrawingRef.current && dragDrawStartRef.current && dragDrawPreview) {
      const start = dragDrawStartRef.current;
      const preview = dragDrawPreview;
      const dist = Math.hypot(preview.currentX - start.x, preview.currentY - start.y);
      const nowTimeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

      if (activeTool === 'hline') {
        const targetPrice = preview.currentPrice;
        const id = `draw_${Date.now()}`;
        const title = 'Mức giá';
        const line = mainSeriesRef.current.createPriceLine({
          price: targetPrice,
          color: drawingColorRef.current,
          lineWidth: drawingWidthRef.current,
          lineStyle: drawingStyleRef.current,
          axisLabelVisible: true,
          title: `${title}: ${fmt(targetPrice)}`,
        });
        setDrawings((prev) => [
          {
            id,
            type: 'hline',
            title,
            price: targetPrice,
            color: drawingColorRef.current,
            lineWidth: drawingWidthRef.current,
            lineStyle: drawingStyleRef.current,
            visible: true,
            locked: false,
            lineRef: line,
            createdAt: nowTimeStr,
          },
          ...prev,
        ]);
        setSelectedDrawingId(id);
        showToast(`✓ Đã đặt đường giá tại ${fmt(targetPrice)} đ`);
        setActiveTool('cursor');
      } else if (activeTool === 'resistance') {
        const targetPrice = preview.currentPrice;
        const id = `draw_${Date.now()}`;
        const title = 'Kháng cự';
        const line = mainSeriesRef.current.createPriceLine({
          price: targetPrice,
          color: '#e11d48',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${title}: ${fmt(targetPrice)}`,
        });
        setDrawings((prev) => [
          {
            id,
            type: 'resistance',
            title,
            price: targetPrice,
            color: '#e11d48',
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            visible: true,
            locked: false,
            lineRef: line,
            createdAt: nowTimeStr,
          },
          ...prev,
        ]);
        setSelectedDrawingId(id);
        showToast(`✓ Đã đặt mức Kháng cự tại ${fmt(targetPrice)} đ`);
        setActiveTool('cursor');
      } else if (activeTool === 'support') {
        const targetPrice = preview.currentPrice;
        const id = `draw_${Date.now()}`;
        const title = 'Hỗ trợ';
        const line = mainSeriesRef.current.createPriceLine({
          price: targetPrice,
          color: '#059669',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${title}: ${fmt(targetPrice)}`,
        });
        setDrawings((prev) => [
          {
            id,
            type: 'support',
            title,
            price: targetPrice,
            color: '#059669',
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            visible: true,
            locked: false,
            lineRef: line,
            createdAt: nowTimeStr,
          },
          ...prev,
        ]);
        setSelectedDrawingId(id);
        showToast(`✓ Đã đặt mức Hỗ trợ tại ${fmt(targetPrice)} đ`);
        setActiveTool('cursor');
      } else if (activeTool === 'alert') {
        const targetPrice = preview.currentPrice;
        const id = `draw_${Date.now()}`;
        const title = 'Cảnh báo giá';
        const line = mainSeriesRef.current.createPriceLine({
          price: targetPrice,
          color: '#f59e0b',
          lineWidth: 2,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `🔔 Cảnh báo: ${fmt(targetPrice)}`,
        });
        setDrawings((prev) => [
          {
            id,
            type: 'alert',
            title,
            price: targetPrice,
            color: '#f59e0b',
            lineWidth: 2,
            lineStyle: LineStyle.Dotted,
            visible: true,
            locked: false,
            alertTriggered: false,
            lineRef: line,
            createdAt: nowTimeStr,
          },
          ...prev,
        ]);
        setSelectedDrawingId(id);
        showToast(`🔔 Đã đặt cảnh báo tại ${fmt(targetPrice)} đ`);
        setActiveTool('cursor');
      } else if (activeTool === 'hray') {
        const targetPrice = preview.currentPrice;
        const targetTime = start.time || preview.currentTime;
        if (targetTime) {
          const id = `draw_${Date.now()}`;
          const title = `Tia ngang (${targetTime})`;
          const points = computeHrayPoints({ time: targetTime, price: targetPrice }, sortedDataRef.current);
          const rSeries = chartRef.current.addSeries(LineSeries, {
            color: drawingColorRef.current,
            lineWidth: drawingWidthRef.current,
            lineStyle: drawingStyleRef.current,
            lastValueVisible: true,
            priceLineVisible: false,
            crosshairMarkerVisible: true,
            title: `Tia ${fmt(targetPrice)}`,
          });
          rSeries.setData(points);
          setDrawings((prev) => [
            {
              id,
              type: 'hray',
              title,
              price: targetPrice,
              color: drawingColorRef.current,
              lineWidth: drawingWidthRef.current,
              lineStyle: drawingStyleRef.current,
              visible: true,
              locked: false,
              p1: { time: targetTime, price: targetPrice },
              seriesRef: rSeries,
              createdAt: nowTimeStr,
            },
            ...prev,
          ]);
          setSelectedDrawingId(id);
          showToast(`✓ Đã đặt tia ngang từ ${targetTime} tại ${fmt(targetPrice)} đ`);
          setActiveTool('cursor');
        }
      } else if (activeTool === 'trendline') {
        if (dist > 8 && start.time && preview.currentTime && start.time !== preview.currentTime) {
          const p1 = { time: start.time, price: start.price };
          const p2 = { time: preview.currentTime, price: preview.currentPrice };
          const linePoints = computeTrendPoints(p1, p2, sortedDataRef.current);
          if (linePoints.length > 0) {
            const tSeries = chartRef.current.addSeries(LineSeries, {
              color: drawingColorRef.current,
              lineWidth: drawingWidthRef.current,
              lineStyle: drawingStyleRef.current,
              lastValueVisible: false,
              priceLineVisible: false,
              crosshairMarkerVisible: true,
              title: 'Trendline',
            });
            tSeries.setData(linePoints);

            const id = `draw_${Date.now()}`;
            setDrawings((prev) => [
              {
                id,
                type: 'trendline',
                title: `Xu hướng (${p1.time.slice(5)} ➔ ${p2.time.slice(5)})`,
                price: p2.price,
                color: drawingColorRef.current,
                lineWidth: drawingWidthRef.current,
                lineStyle: drawingStyleRef.current,
                visible: true,
                locked: false,
                p1,
                p2,
                seriesRef: tSeries,
                createdAt: nowTimeStr,
              },
              ...prev,
            ]);
            setSelectedDrawingId(id);
            showToast(`✓ Đã vẽ đường xu hướng thành công!`);
            setActiveTool('cursor');
          }
        }
      } else if (activeTool === 'fibo') {
        if (dist > 8) {
          const p1 = start.price;
          const p2 = preview.currentPrice;
          const diff = p1 - p2;
          const createdFiboLines = [];

          FIBO_RATIOS.forEach((lvl) => {
            const lvlPrice = Math.round(p2 + (1 - lvl.ratio) * diff);
            try {
              const fLine = mainSeriesRef.current.createPriceLine({
                price: lvlPrice,
                color: lvl.color,
                lineWidth: 1.5,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: `Fibo ${lvl.label}: ${fmt(lvlPrice)}`,
              });
              createdFiboLines.push({
                ratio: lvl.ratio,
                label: lvl.label,
                price: lvlPrice,
                color: lvl.color,
                lineRef: fLine,
              });
            } catch (err) {}
          });

          const id = `draw_${Date.now()}`;
          setDrawings((prev) => [
            {
              id,
              type: 'fibo',
              title: `Fibo (${fmt(Math.max(p1, p2))} - ${fmt(Math.min(p1, p2))})`,
              price: Math.round((p1 + p2) / 2),
              color: '#06b6d4',
              lineWidth: 1.5,
              lineStyle: LineStyle.Dashed,
              visible: true,
              locked: false,
              fiboHigh: Math.max(p1, p2),
              fiboLow: Math.min(p1, p2),
              fiboLevels: createdFiboLines,
              createdAt: nowTimeStr,
            },
            ...prev,
          ]);
          setSelectedDrawingId(id);
          showToast(`✓ Đã vẽ Thoái lui Fibonacci (7 mức từ ${fmt(p1)} đ đến ${fmt(p2)} đ)`);
          setActiveTool('cursor');
        }
      } else if (activeTool === 'measure') {
        if (dist > 8 && start.time && preview.currentTime) {
          const [startD, endD] =
            new Date(start.time) <= new Date(preview.currentTime)
              ? [start.time, preview.currentTime]
              : [preview.currentTime, start.time];
          const dataSlice = sortedDataRef.current.filter(
            (d) => d.tradingDate >= startD && d.tradingDate <= endD
          );
          const totalVol = dataSlice.reduce((sum, d) => sum + (d.volume || 0), 0);

          setMeasureResult({
            t1: start.time,
            t2: preview.currentTime,
            p1: start.price,
            p2: preview.currentPrice,
            diff: preview.diff,
            pct: preview.pct,
            bars: dataSlice.length || 1,
            volume: totalVol,
            isUp: preview.diff >= 0,
          });
          showToast(
            `✓ Kết quả đo: ${preview.diff >= 0 ? '+' : ''}${fmt(preview.diff)} đ (${
              preview.pct >= 0 ? '+' : ''
            }${preview.pct.toFixed(2)}%)`
          );
          setActiveTool('cursor');
        }
      }

      setDragDrawPreview(null);
      isDragDrawingRef.current = false;
      dragDrawStartRef.current = null;
    }

    // 3. Kết thúc nắm kéo di chuyển đường vẽ có sẵn (Drag-to-Move Drop)
    if (isDraggingLineRef.current && draggingLineObjRef.current) {
      const lineObj = draggingLineObjRef.current;
      isDraggingLineRef.current = false;
      setDraggingLineId(null);
      setDrawings((prev) =>
        prev.map((d) => (d.id === lineObj.id ? { ...lineObj } : d))
      );
      setSelectedDrawingId(lineObj.id);
      draggingLineObjRef.current = null;
      draggingHandleTypeRef.current = null;
      dragOriginRef.current = null;
    }
  };

  // Click chọn để Highlight hoặc nắm kéo tự do đường kẻ có sẵn:
  // - Hỗ trợ kéo 2D tự do ('line'): Di chuyển cả Trái/Phải lẫn Lên/Xuống
  // - Hỗ trợ xoay tự do 2 đầu mút ('p1', 'p2'): Nghiêng góc bất kỳ thay vì chỉ song song với đường ban đầu
  const handleLinePointerDown = (e, drawing, handleType = 'line') => {
    e.stopPropagation();
    setSelectedDrawingId(drawing.id);
    setSelectedIndicator(null);
    setIndicatorBadgePos(null);

    if (drawing.locked) {
      showToast(`🔒 Đường "${drawing.title}" đang khóa — Mở khóa để di chuyển hoặc xóa`);
      return;
    }

    const rect = chartViewportRef.current?.getBoundingClientRect();
    const rawX = rect ? e.clientX - rect.left : 200;
    const rawY = rect ? e.clientY - rect.top : 200;
    const pt = getMagnetSnappedPoint(rawX, rawY);
    const allBars = sortedDataRef.current;
    const startLogical =
      chartRef.current?.timeScale().coordinateToLogical(rawX) ?? Math.max(0, allBars.length - 1);

    let effectiveHandle = handleType;
    let workingDrawing = { ...drawing };

    // 1. Tự động nhận diện khi người dùng bấm gần đầu mút P1 hoặc P2 của Trendline để xoay góc nghiêng ngay
    if (workingDrawing.type === 'trendline' && effectiveHandle === 'line' && workingDrawing.p1 && workingDrawing.p2) {
      const x1 = getXFromTime(workingDrawing.p1.time);
      const y1 = getYFromPrice(workingDrawing.p1.price);
      const x2 = getXFromTime(workingDrawing.p2.time);
      const y2 = getYFromPrice(workingDrawing.p2.price);
      if (x1 != null && y1 != null && x2 != null && y2 != null) {
        const d1 = Math.hypot(rawX - x1, rawY - y1);
        const d2 = Math.hypot(rawX - x2, rawY - y2);
        const segLen = Math.hypot(x2 - x1, y2 - y1);
        const threshold = Math.max(28, segLen * 0.24);
        if (d1 <= threshold && d1 <= d2) {
          effectiveHandle = 'p1';
        } else if (d2 <= threshold) {
          effectiveHandle = 'p2';
        }
      }
    }

    // 2. Nếu người dùng nắm kéo chốt xoay đầu trái ('p1') hoặc đầu phải ('p2') trên đường ngang (hline, resistance, support, price, hray),
    // tự động chuyển đổi sang đường tự do 2 điểm (trendline) để có thể bẻ góc nghiêng tùy thích!
    if (
      (effectiveHandle === 'p1' || effectiveHandle === 'p2') &&
      (['hline', 'resistance', 'support', 'price'].includes(workingDrawing.type) ||
        (workingDrawing.type === 'hray' && effectiveHandle === 'p2')) &&
      chartRef.current &&
      allBars.length >= 2
    ) {
      const vw = chartViewportRef.current?.clientWidth || 700;
      const leftTime =
        workingDrawing.p1?.time ||
        getTimeFromX(Math.max(50, vw * 0.14)) ||
        allBars[Math.max(0, allBars.length - 35)]?.tradingDate;
      const rightTime =
        getTimeFromX(Math.min(vw - 75, vw * 0.84)) ||
        allBars[allBars.length - 1]?.tradingDate;
      const baseP = workingDrawing.price ?? pt.price ?? 10000;

      if (workingDrawing.lineRef && mainSeriesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(workingDrawing.lineRef);
        } catch {}
      }
      if (workingDrawing.seriesRef && chartRef.current) {
        try {
          chartRef.current.removeSeries(workingDrawing.seriesRef);
        } catch {}
      }

      const initP1 = { time: leftTime, price: baseP };
      const initP2 = {
        time: rightTime !== leftTime ? rightTime : allBars[allBars.length - 1].tradingDate,
        price: baseP,
      };
      const pts = computeTrendPoints(initP1, initP2, allBars);
      let tSeries = null;
      try {
        tSeries = chartRef.current.addSeries(LineSeries, {
          color: workingDrawing.color || '#2563eb',
          lineWidth: workingDrawing.lineWidth || 2,
          lineStyle: workingDrawing.lineStyle ?? LineStyle.Solid,
          lastValueVisible: false,
          priceLineVisible: false,
          crosshairMarkerVisible: true,
          title: workingDrawing.title,
        });
        if (pts.length > 0) tSeries.setData(pts);
      } catch {}

      workingDrawing = {
        ...workingDrawing,
        type: 'trendline',
        lineRef: null,
        seriesRef: tSeries,
        p1: initP1,
        p2: initP2,
      };
      setDrawings((prev) => prev.map((d) => (d.id === workingDrawing.id ? workingDrawing : d)));
    }

    // 3. Lưu mốc gốc để tính độ dịch chuyển 2 chiều (deltaIdx & deltaPrice)
    const p1Idx = workingDrawing.p1
      ? allBars.findIndex((b) => b.tradingDate === workingDrawing.p1.time)
      : -1;
    const p2Idx = workingDrawing.p2
      ? allBars.findIndex((b) => b.tradingDate === workingDrawing.p2.time)
      : -1;

    dragOriginRef.current = {
      startLogical,
      startPrice: pt.price ?? workingDrawing.price ?? 0,
      p1Idx: p1Idx !== -1 ? p1Idx : Math.max(0, allBars.length - 20),
      p2Idx: p2Idx !== -1 ? p2Idx : Math.max(0, allBars.length - 1),
      p1Price: workingDrawing.p1?.price ?? workingDrawing.price ?? 0,
      p2Price: workingDrawing.p2?.price ?? workingDrawing.price ?? 0,
      fiboHigh: workingDrawing.fiboHigh ?? workingDrawing.price ?? 0,
      fiboLow: workingDrawing.fiboLow ?? workingDrawing.price ?? 0,
    };

    try {
      overlaySvgRef.current?.setPointerCapture?.(e.pointerId);
    } catch {
      e.target.setPointerCapture?.(e.pointerId);
    }
    isDraggingLineRef.current = true;
    draggingLineObjRef.current = workingDrawing;
    draggingHandleTypeRef.current = effectiveHandle;
    setDraggingLineId(workingDrawing.id);
  };

  // Chọn công cụ từ Left Rail
  const selectTool = (tool) => {
    if (activeTool === tool) {
      setActiveTool('cursor');
      activeToolRef.current = 'cursor';
      showToast('Đã về chế độ Con trỏ chuột');
    } else {
      setActiveTool(tool);
      activeToolRef.current = tool;
      if (tool === 'resistance') {
        setDrawingColor('#e11d48');
        setDrawingStyle(LineStyle.Dashed);
        showToast('Kháng cự: Nhấn chuột và KÉO THẢ trực tiếp trên biểu đồ để đặt mức cản');
      } else if (tool === 'support') {
        setDrawingColor('#059669');
        setDrawingStyle(LineStyle.Dashed);
        showToast('Hỗ trợ: Nhấn chuột và KÉO THẢ trực tiếp trên biểu đồ để đặt mức đỡ');
      } else if (tool === 'hline') {
        setDrawingColor('#2563eb');
        setDrawingStyle(LineStyle.Solid);
        showToast('Đường kẻ ngang: Nhấn chuột và KÉO THẢ trực tiếp đến mức giá mong muốn');
      } else if (tool === 'trendline') {
        showToast('Đường xu hướng: Nhấn chuột tại Đỉnh/Đáy đầu và KÉO THẢ đến điểm thứ hai');
      } else if (tool === 'hray') {
        showToast('Tia ngang: Nhấn chuột và kéo để chiếu tia về tương lai');
      } else if (tool === 'fibo') {
        showToast('Fibonacci: Nhấn giữ chuột tại Đỉnh và KÉO THẢ xuống Đáy để xem 7 tỷ lệ vàng');
      } else if (tool === 'alert') {
        showToast('Đặt cảnh báo giá: Nhấn và kéo thả đến mức giá bạn muốn nhận thông báo');
      } else if (tool === 'brush') {
        showToast('Bút vẽ tự do: Nhấn giữ và KÉO CHUỘT để vẽ trực tiếp bất kỳ hình dạng nào');
      } else if (tool === 'hand') {
        showToast('Chế độ Nắm & Kéo: Rê chuột lên các đường kẻ để nắm kéo thay đổi giá');
      } else if (tool === 'measure') {
        showToast('Thước đo biên độ: Nhấn chuột và KÉO THẢ phủ qua các cây nến để đo');
      }
    }
    trendStartRef.current = null;
    fiboStartRef.current = null;
    measureStartRef.current = null;
    setTrendStep(1);
    setFiboStep(1);
    setMeasureStep(1);
  };

  const toggleCrosshairMode = () => {
    const next = !crosshairMagnet;
    setCrosshairMagnet(next);
    magnetRef.current = next;
    if (!next) {
      setMagnetSnapPoint(null);
    }
    if (chartRef.current) {
      const magnetModeConst =
        CrosshairMode.MagnetOHLC !== undefined ? CrosshairMode.MagnetOHLC : CrosshairMode.Magnet;
      chartRef.current.applyOptions({
        crosshair: {
          mode: next ? magnetModeConst : CrosshairMode.Normal,
        },
      });
    }
    showToast(
      next
        ? '🧲 Đã BẬT Nam châm: Tự động hút dính Đỉnh / Đáy / Mở / Đóng (OHLC) khi rê chuột & vẽ đường'
        : 'Đã TẮT Nam châm: Di chuyển con trỏ tự do'
    );
  };

  const handleFitContent = () => {
    if (chartRef.current) {
      chartRef.current.timeScale().fitContent();
      setCoordTick((v) => (v + 1) % 10000);
    }
  };

  const takeSnapshot = () => {
    try {
      const canvas =
        chartRef.current?.takeScreenshot?.() ||
        chartViewportRef.current?.querySelector('canvas');
      if (!canvas) return;
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.download = `${stock?.ticker || 'chart'}_${selectedRange}_${new Date()
        .toISOString()
        .slice(0, 10)}.png`;
      a.href = url;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      console.error('Lỗi chụp ảnh biểu đồ:', err);
    }
  };

  const toggleFullscreen = () => {
    if (!workspaceRef.current) return;
    if (!document.fullscreenElement) {
      workspaceRef.current
        .requestFullscreen?.()
        .then(() => {
          setIsFullscreen(true);
          setTimeout(() => {
            chartRef.current?.timeScale().fitContent();
            setCoordTick((v) => (v + 1) % 10000);
          }, 100);
        })
        .catch((err) => console.error('Lỗi fullscreen:', err));
    } else {
      document.exitFullscreen?.().then(() => {
        setIsFullscreen(false);
        setTimeout(() => {
          chartRef.current?.timeScale().fitContent();
          setCoordTick((v) => (v + 1) % 10000);
        }, 100);
      });
    }
  };

  const activeDrawing = useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId) || null,
    [drawings, selectedDrawingId]
  );

  const filteredDrawings = useMemo(() => {
    if (inspectorFilter === 'level')
      return drawings.filter((d) => ['hline', 'resistance', 'support', 'price'].includes(d.type));
    if (inspectorFilter === 'trend')
      return drawings.filter((d) => ['trendline', 'hray'].includes(d.type));
    if (inspectorFilter === 'fibo') return drawings.filter((d) => d.type === 'fibo');
    if (inspectorFilter === 'alert') return drawings.filter((d) => d.type === 'alert');
    return drawings;
  }, [drawings, inspectorFilter]);

  // Xác định cờ cho phép bắt sự kiện pointer trên SVG Overlay
  const isOverlayInteractive =
    activeTool !== 'cursor' ||
    draggingLineId !== null ||
    isDraggingLineRef.current ||
    isDragDrawingRef.current;

  return (
    <div
      className={`tv-workspace ${isFullscreen ? 'tv-fullscreen' : ''}`}
      ref={workspaceRef}
      style={{ height: fullHeight ? '100%' : undefined }}
    >
      {/* 1. TOP TOOLBAR (TradingView Style) */}
      <div className="tv-top-toolbar">
        <div className="tv-tb-left">
          {/* Symbol info */}
          <div className="tv-symbol-badge">
            <span className="tv-sym-ticker">{stock?.ticker || 'TICKER'}</span>
            <span className="tv-sym-exch">{stock?.exchange || 'HOSE'}</span>
          </div>

          {/* Chart Style Switcher */}
          <div className="tv-btn-group" title="Kiểu hiển thị đồ thị">
            <button
              className={`tv-seg-btn ${chartType === 'candle' ? 'active' : ''}`}
              onClick={() => setChartType('candle')}
            >
              Nến Nhật
            </button>
            <button
              className={`tv-seg-btn ${chartType === 'line' ? 'active' : ''}`}
              onClick={() => setChartType('line')}
            >
              Đường Line
            </button>
            <button
              className={`tv-seg-btn ${chartType === 'area' ? 'active' : ''}`}
              onClick={() => setChartType('area')}
            >
              Vùng Area
            </button>
            <button
              className={`tv-seg-btn ${chartType === 'bar' ? 'active' : ''}`}
              onClick={() => setChartType('bar')}
            >
              Thanh Bar
            </button>
          </div>

          {/* Indicator Quick Toggles */}
          <div className="tv-ind-group">
            <button
              className={`tv-ind-pill ${activeIndicators.ma20 ? 'active' : ''}`}
              onClick={() => setActiveIndicators((prev) => ({ ...prev, ma20: !prev.ma20 }))}
              title="Đường trung bình MA20"
            >
              <span className="tv-ind-dot dot-ma20"></span>
              MA20
            </button>
            <button
              className={`tv-ind-pill ${activeIndicators.ma50 ? 'active' : ''}`}
              onClick={() => setActiveIndicators((prev) => ({ ...prev, ma50: !prev.ma50 }))}
              title="Đường trung bình MA50"
            >
              <span className="tv-ind-dot dot-ma50"></span>
              MA50
            </button>
            <button
              className={`tv-ind-pill ${activeIndicators.ema20 ? 'active' : ''}`}
              onClick={() => setActiveIndicators((prev) => ({ ...prev, ema20: !prev.ema20 }))}
              title="Đường lũy thừa EMA20"
            >
              <span className="tv-ind-dot dot-ema20"></span>
              EMA20
            </button>
            <button
              className={`tv-ind-pill ${activeIndicators.bb ? 'active' : ''}`}
              onClick={() => setActiveIndicators((prev) => ({ ...prev, bb: !prev.bb }))}
              title="Dải Bollinger Bands"
            >
              <span className="tv-ind-dot dot-bb"></span>
              Bollinger
            </button>
            <button
              className={`tv-ind-pill ${activeIndicators.volume ? 'active' : ''}`}
              onClick={() => setActiveIndicators((prev) => ({ ...prev, volume: !prev.volume }))}
              title="Cột Khối lượng"
            >
              <span className="tv-ind-dot dot-vol"></span>
              Khối lượng
            </button>
          </div>
        </div>

        <div className="tv-tb-right">
          {/* Nút mở nhanh Line Inspector */}
          <button
            className={`tv-tool-btn ${showLineInspector ? 'active' : ''}`}
            onClick={() => setShowLineInspector((prev) => !prev)}
            title="Quản lý & Tinh chỉnh chuyên sâu các đường kẻ"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
              <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
              <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
              <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
            </svg>
            Quản lý đường vẽ {drawings.length > 0 && `(${drawings.length})`}
          </button>

          <button className="tv-tool-btn" onClick={handleFitContent} title="Căn vừa vặn đồ thị">
            Căn vừa
          </button>
          <button className="tv-tool-btn" onClick={takeSnapshot} title="Lưu ảnh biểu đồ (PNG)">
            Chụp ảnh
          </button>
          <button className="tv-tool-btn" onClick={toggleFullscreen} title="Bật/Tắt chế độ toàn màn hình">
            {isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
          </button>
        </div>
      </div>

      {/* 2. DYNAMIC CURSOR LEGEND BAR */}
      <div className="tv-legend-bar">
        <div className="tv-legend-ohlc">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
            <strong>{stock?.ticker}</strong> · 1D
          </span>
          <span>
            O: <strong>{fmt(legendData ? legendData.open : lastCandleRef.current?.open ?? stock?.openPrice)}</strong>
          </span>
          <span>
            H: <strong>{fmt(legendData ? legendData.high : lastCandleRef.current?.high ?? stock?.highPrice)}</strong>
          </span>
          <span>
            L: <strong>{fmt(legendData ? legendData.low : lastCandleRef.current?.low ?? stock?.lowPrice)}</strong>
          </span>
          <span>
            C:{' '}
            <strong className={cls(legendData ? legendData.change : stock?.change)}>
              {fmt(legendData ? legendData.close : lastCandleRef.current?.close ?? stock?.currentPrice)}
            </strong>
          </span>
          {legendData ? (
            <span className={cls(legendData.change)}>
              ({legendData.changePct > 0 ? '+' : ''}
              {legendData.changePct.toFixed(2)}%)
            </span>
          ) : stock?.changePercent != null ? (
            <span className={cls(stock.change)}>
              ({stock.changePercent > 0 ? '+' : ''}
              {Number(stock.changePercent).toFixed(2)}%)
            </span>
          ) : null}
        </div>

        <div className="tv-legend-inds">
          {activeIndicators.ma20 && (
            <span
              className={`tv-ind-legend-item ind-ma20 ${selectedIndicator === 'ma20' ? 'is-selected' : ''}`}
              onClick={() => {
                setSelectedIndicator((prev) => (prev === 'ma20' ? null : 'ma20'));
                setSelectedDrawingId(null);
              }}
              title="Click để Highlight đường MA20 (Nhấn Delete hoặc bấm ✕ để xóa)"
            >
              MA20: {fmt(legendData?.ma20 ?? latestIndicatorsRef.current.ma20)}
              <button
                type="button"
                className="tv-ind-del-x"
                onClick={(e) => {
                  e.stopPropagation();
                  removeIndicatorLine('ma20');
                }}
                title="Xóa đường MA20"
              >
                ✕
              </button>
            </span>
          )}
          {activeIndicators.ma50 && (
            <span
              className={`tv-ind-legend-item ind-ma50 ${selectedIndicator === 'ma50' ? 'is-selected' : ''}`}
              onClick={() => {
                setSelectedIndicator((prev) => (prev === 'ma50' ? null : 'ma50'));
                setSelectedDrawingId(null);
              }}
              title="Click để Highlight đường MA50 (Nhấn Delete hoặc bấm ✕ để xóa)"
            >
              MA50: {fmt(legendData?.ma50 ?? latestIndicatorsRef.current.ma50)}
              <button
                type="button"
                className="tv-ind-del-x"
                onClick={(e) => {
                  e.stopPropagation();
                  removeIndicatorLine('ma50');
                }}
                title="Xóa đường MA50"
              >
                ✕
              </button>
            </span>
          )}
          {activeIndicators.ema20 && (
            <span
              className={`tv-ind-legend-item ind-ema20 ${selectedIndicator === 'ema20' ? 'is-selected' : ''}`}
              onClick={() => {
                setSelectedIndicator((prev) => (prev === 'ema20' ? null : 'ema20'));
                setSelectedDrawingId(null);
              }}
              title="Click để Highlight đường EMA20 (Nhấn Delete hoặc bấm ✕ để xóa)"
            >
              EMA20: {fmt(legendData?.ema20 ?? latestIndicatorsRef.current.ema20)}
              <button
                type="button"
                className="tv-ind-del-x"
                onClick={(e) => {
                  e.stopPropagation();
                  removeIndicatorLine('ema20');
                }}
                title="Xóa đường EMA20"
              >
                ✕
              </button>
            </span>
          )}
          {activeIndicators.bb && (
            <span
              className={`tv-ind-legend-item ind-bb ${selectedIndicator === 'bb' ? 'is-selected' : ''}`}
              onClick={() => {
                setSelectedIndicator((prev) => (prev === 'bb' ? null : 'bb'));
                setSelectedDrawingId(null);
              }}
              title="Click để Highlight dải Bollinger Bands (Nhấn Delete hoặc bấm ✕ để xóa)"
            >
              BB(20,2):{' '}
              {(legendData?.bb || latestIndicatorsRef.current.bb)
                ? `${fmt((legendData?.bb || latestIndicatorsRef.current.bb).upper)} / ${fmt(
                    (legendData?.bb || latestIndicatorsRef.current.bb).middle
                  )} / ${fmt((legendData?.bb || latestIndicatorsRef.current.bb).lower)}`
                : '—'}
              <button
                type="button"
                className="tv-ind-del-x"
                onClick={(e) => {
                  e.stopPropagation();
                  removeIndicatorLine('bb');
                }}
                title="Xóa dải Bollinger"
              >
                ✕
              </button>
            </span>
          )}
          {activeIndicators.volume && (
            <span className="tv-ind-legend-item ind-vol">
              VOL: {fmtVol(legendData ? legendData.volume : lastCandleRef.current?.volume ?? stock?.volume)}
              <button
                type="button"
                className="tv-ind-del-x"
                onClick={(e) => {
                  e.stopPropagation();
                  removeIndicatorLine('volume');
                }}
                title="Ẩn cột Khối lượng"
              >
                ✕
              </button>
            </span>
          )}
        </div>
      </div>

      {/* 4. MAIN BODY: LEFT DRAWING RAIL + CHART VIEWPORT + INTERACTIVE SVG OVERLAY */}
      <div className="tv-body-layout">
        {/* Left Drawing & Analysis Rail (Standard TradingView Tools) */}
        <div className="tv-left-rail" role="toolbar" aria-label="Thanh công cụ vẽ kỹ thuật">
          {/* Nút cuộn lên (Scroll Up Button) */}
          <button
            type="button"
            className={`tv-rail-scroll-btn btn-up ${canScrollUp ? 'active' : 'disabled'}`}
            onClick={() => handleScrollRail('up')}
            disabled={!canScrollUp}
            title={canScrollUp ? 'Cuộn lên các công cụ phía trên' : ''}
            aria-label="Cuộn lên"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>

          {/* Vùng danh sách công cụ cuộn (chỉ hiện vài công cụ cơ bản) */}
          <div
            className="tv-left-rail-scrollable"
            ref={railScrollRef}
            onScroll={checkRailScroll}
          >
            {/* 1. Crosshair / Normal Cursor */}
          <button
            className={`tv-rail-btn ${activeTool === 'cursor' ? 'active' : ''}`}
            onClick={() => selectTool('cursor')}
            title="Con trỏ chuột (Crosshair)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <line x1="12" y1="3" x2="12" y2="7" />
              <line x1="12" y1="17" x2="12" y2="21" />
              <line x1="3" y1="12" x2="7" y2="12" />
              <line x1="17" y1="12" x2="21" y2="12" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
            </svg>
          </button>

          {/* 2. Chế độ Nắm & Kéo di chuyển trực tiếp (Hand / Drag Tool) */}
          <button
            className={`tv-rail-btn ${activeTool === 'hand' ? 'active' : ''}`}
            onClick={() => selectTool('hand')}
            title="Chế độ Nắm & Kéo (Drag & Move): Nắm kéo trực tiếp các đường kẻ để thay đổi giá"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0" />
              <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2" />
              <path d="M10 10.5V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
            </svg>
          </button>

          <div className="tv-rail-divider"></div>

          {/* 4. Horizontal Price Line */}
          <button
            className={`tv-rail-btn ${activeTool === 'hline' ? 'active' : ''}`}
            onClick={() => selectTool('hline')}
            title="Đường kẻ ngang: Nhấn giữ và KÉO THẢ chuột đến mức giá mong muốn"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="2" y1="12" x2="22" y2="12" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" />
            </svg>
          </button>

          {/* 5. Trendline */}
          <button
            className={`tv-rail-btn ${activeTool === 'trendline' ? 'active' : ''}`}
            onClick={() => selectTool('trendline')}
            title="Đường xu hướng (Trendline): Nhấn giữ và KÉO THẢ từ Đỉnh ➔ Đáy"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="4" y1="19" x2="20" y2="5" />
              <circle cx="4" cy="19" r="2.5" fill="currentColor" />
              <circle cx="20" cy="5" r="2.5" fill="currentColor" />
            </svg>
          </button>

          {/* 6. Horizontal Ray (Tia nằm ngang) */}
          <button
            className={`tv-rail-btn ${activeTool === 'hray' ? 'active' : ''}`}
            onClick={() => selectTool('hray')}
            title="Tia nằm ngang: Nhấn giữ và KÉO THẢ từ nến được chọn về tương lai"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="5" y1="12" x2="21" y2="12" />
              <circle cx="5" cy="12" r="2.5" fill="currentColor" />
              <polyline points="16 8 21 12 16 16" />
            </svg>
          </button>

          {/* 7. Fibonacci Retracement */}
          <button
            className={`tv-rail-btn ${activeTool === 'fibo' ? 'active' : ''}`}
            onClick={() => selectTool('fibo')}
            title="Thoái lui Fibonacci: Nhấn giữ và KÉO THẢ từ Đỉnh xuống Đáy"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="3" y1="4" x2="21" y2="4" />
              <line x1="3" y1="9" x2="21" y2="9" strokeDasharray="2 2" />
              <line x1="3" y1="15" x2="21" y2="15" strokeDasharray="2 2" />
              <line x1="3" y1="20" x2="21" y2="20" />
              <line x1="5" y1="4" x2="19" y2="20" stroke="#06b6d4" strokeWidth="1.5" />
            </svg>
          </button>

          {/* 8. Resistance Level */}
          <button
            className={`tv-rail-btn ${activeTool === 'resistance' ? 'active' : ''}`}
            onClick={() => selectTool('resistance')}
            title="Mức Kháng cự (+R): Nhấn giữ và KÉO THẢ cản đỉnh"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#e11d48" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="2" y1="7" x2="22" y2="7" strokeDasharray="3 3" />
              <polyline points="8 15 12 11 16 15" />
              <line x1="12" y1="11" x2="12" y2="21" />
            </svg>
          </button>

          {/* 9. Support Level */}
          <button
            className={`tv-rail-btn ${activeTool === 'support' ? 'active' : ''}`}
            onClick={() => selectTool('support')}
            title="Mức Hỗ trợ (+S): Nhấn giữ và KÉO THẢ đỡ đáy"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="2" y1="17" x2="22" y2="17" strokeDasharray="3 3" />
              <polyline points="8 9 12 13 16 9" />
              <line x1="12" y1="13" x2="12" y2="3" />
            </svg>
          </button>

          {/* 10. Price Alert Line */}
          <button
            className={`tv-rail-btn ${activeTool === 'alert' ? 'active' : ''}`}
            onClick={() => selectTool('alert')}
            title="Đặt cảnh báo giá: Kéo thả đến mức giá cần thông báo"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
          </button>

          {/* 11. Current Market Price */}
          <button
            className="tv-rail-btn"
            onClick={addCurrentPriceLine}
            title="Kẻ mức Giá thị trường hiện tại"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="2" y1="12" x2="22" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </button>

          {/* 12. Measure Tool */}
          <button
            className={`tv-rail-btn ${activeTool === 'measure' ? 'active' : ''}`}
            onClick={() => selectTool('measure')}
            title="Thước đo biên độ: Nhấn và KÉO THẢ phủ qua các cây nến để đo"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12h20M2 7v10M22 7v10M7 9v6M12 10v4M17 9v6" />
            </svg>
          </button>

          <div className="tv-rail-divider"></div>

          {/* 13. Magnet Mode Toggle */}
          <button
            className={`tv-rail-btn ${crosshairMagnet ? 'active' : ''}`}
            onClick={toggleCrosshairMode}
            title={crosshairMagnet ? 'Chế độ nam châm: ĐANG BẬT (Bắt dính OHLC)' : 'Chế độ nam châm: ĐANG TẮT (Tự do)'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 4v7a8 8 0 0 0 16 0V4" />
              <line x1="4" y1="9" x2="8" y2="9" />
              <line x1="16" y1="9" x2="20" y2="9" />
            </svg>
          </button>

          {/* 14. Line Inspector Toggle Button */}
          <button
            className={`tv-rail-btn tv-rail-btn-inspector ${showLineInspector ? 'active' : ''}`}
            onClick={() => setShowLineInspector((prev) => !prev)}
            title="Quản lý & Tinh chỉnh chuyên sâu các đường kẻ (Line Inspector)"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
              <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
              <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
              <line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
            </svg>
            {drawings.length > 0 && <span className="tv-rail-badge-count">{drawings.length}</span>}
          </button>

          {/* 15. Trash / Clear Drawings */}
          <button
            className="tv-rail-btn btn-danger"
            onClick={clearAllLines}
            title="Xóa tất cả các đường vẽ chưa khóa & kết quả đo"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          </button>

          <div className="tv-rail-divider"></div>

          {/* 16. Tools User Guide / Help */}
          <button
            className={`tv-rail-btn tv-rail-btn-help ${showGuide ? 'active' : ''}`}
            onClick={() => setShowGuide((prev) => !prev)}
            title="Hướng dẫn sử dụng các công cụ vẽ kỹ thuật"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
              <line x1="12" y1="17" x2="12.01" y2="17" strokeWidth="2.5" />
            </svg>
          </button>
        </div>

        {/* Nút cuộn xuống (Scroll Down Button) */}
        <button
          type="button"
          className={`tv-rail-scroll-btn btn-down ${canScrollDown ? 'active' : 'disabled'}`}
          onClick={() => handleScrollRail('down')}
          disabled={!canScrollDown}
          title={canScrollDown ? 'Cuộn xuống xem thêm công cụ khác' : ''}
          aria-label="Cuộn xuống"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
          {canScrollDown && <span className="tv-rail-scroll-dot" />}
        </button>
      </div>

        {/* Chart Viewport Canvas */}
        <div
          className={`tv-chart-viewport ${activeTool !== 'cursor' && activeTool !== 'hand' ? 'cursor-draw' : ''} ${
            activeTool === 'hand' ? 'cursor-hand' : ''
          }`}
          ref={chartViewportRef}
        >
          {/* Real-time Toast Feedback Notification */}
          {toastMsg && (
            <div className="tv-chart-toast" role="status">
              {toastMsg}
            </div>
          )}

          {/* =========================================================================
              🎨 LỚP SVG TƯƠNG TÁC: NẮM KÉO DI CHUYỂN & KÉO THẢ VẼ TRỰC TIẾP
              ========================================================================= */}
          <svg
            ref={overlaySvgRef}
            className="tv-interactive-drawing-overlay"
            onPointerDown={handleOverlayPointerDown}
            onPointerMove={handleOverlayPointerMove}
            onPointerUp={handleOverlayPointerUp}
            style={{
              pointerEvents: isOverlayInteractive ? 'all' : 'none',
            }}
          >
            {/* 1. VẼ CÁC ĐƯỜNG BÚT TỰ DO (BRUSH PATHS) */}
            {brushPaths.map((bp, i) => (
              <path
                key={i}
                d={`M ${bp.points.join(' L ')}`}
                stroke={bp.color}
                strokeWidth={bp.width || 2}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}

            {/* Vệt bút đang vẽ dở */}
            {currentBrushStroke && (
              <path
                d={`M ${currentBrushStroke.points.join(' L ')}`}
                stroke={currentBrushStroke.color}
                strokeWidth={currentBrushStroke.width || 2}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* 2. LIVE RUBBERBAND PREVIEW KHI ĐANG NHẤN & KÉO THẢ CHUỘT VẼ */}
            {dragDrawPreview && (
              <g className="tv-drag-preview-group">
                {/* 2.1 Đường kẻ ngang / Kháng cự / Hỗ trợ / Cảnh báo */}
                {['hline', 'resistance', 'support', 'alert'].includes(dragDrawPreview.tool) && (
                  <>
                    <line
                      x1={0}
                      y1={dragDrawPreview.currentY}
                      x2="100%"
                      y2={dragDrawPreview.currentY}
                      stroke={
                        dragDrawPreview.tool === 'resistance'
                          ? '#e11d48'
                          : dragDrawPreview.tool === 'support'
                          ? '#059669'
                          : dragDrawPreview.tool === 'alert'
                          ? '#f59e0b'
                          : drawingColor
                      }
                      strokeWidth={2}
                      strokeDasharray="4 3"
                    />
                    <g transform={`translate(${Math.max(80, dragDrawPreview.currentX)}, ${dragDrawPreview.currentY - 14})`}>
                      <rect x="-45" y="-10" width="90" height="20" rx="4" fill="#0f172a" />
                      <text x="0" y="4" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold">
                        {fmt(dragDrawPreview.currentPrice)} đ
                      </text>
                    </g>
                  </>
                )}

                {/* 2.2 Đường xu hướng (Trendline Rubberband) */}
                {dragDrawPreview.tool === 'trendline' && (
                  <>
                    <line
                      x1={dragDrawPreview.startX}
                      y1={dragDrawPreview.startY}
                      x2={dragDrawPreview.currentX}
                      y2={dragDrawPreview.currentY}
                      stroke={drawingColor}
                      strokeWidth={2}
                      strokeDasharray="4 2"
                    />
                    <circle cx={dragDrawPreview.startX} cy={dragDrawPreview.startY} r="5" fill={drawingColor} />
                    <circle cx={dragDrawPreview.currentX} cy={dragDrawPreview.currentY} r="5" fill={drawingColor} />
                    <g transform={`translate(${dragDrawPreview.currentX + 15}, ${dragDrawPreview.currentY - 10})`}>
                      <rect x="0" y="-10" width="115" height="22" rx="4" fill="rgba(15, 23, 42, 0.9)" />
                      <text x="8" y="5" fill="#ffffff" fontSize="10" fontWeight="bold">
                        {fmt(dragDrawPreview.currentPrice)} đ ({dragDrawPreview.pct > 0 ? '+' : ''}{dragDrawPreview.pct.toFixed(2)}%)
                      </text>
                    </g>
                  </>
                )}

                {/* 2.3 Tia ngang (HRay Rubberband) */}
                {dragDrawPreview.tool === 'hray' && (
                  <>
                    <line
                      x1={dragDrawPreview.startX}
                      y1={dragDrawPreview.currentY}
                      x2="100%"
                      y2={dragDrawPreview.currentY}
                      stroke={drawingColor}
                      strokeWidth={2}
                    />
                    <circle cx={dragDrawPreview.startX} cy={dragDrawPreview.currentY} r="5" fill={drawingColor} />
                    <g transform={`translate(100, ${dragDrawPreview.currentY - 14})`}>
                      <rect x="-45" y="-10" width="90" height="20" rx="4" fill="#0f172a" />
                      <text x="0" y="4" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="bold">
                        Tia: {fmt(dragDrawPreview.currentPrice)}
                      </text>
                    </g>
                  </>
                )}

                {/* 2.4 Thoái lui Fibonacci (Fibo Rubberband) */}
                {dragDrawPreview.tool === 'fibo' && (
                  <g>
                    {FIBO_RATIOS.map((lvl) => {
                      const lvlY =
                        dragDrawPreview.startY +
                        lvl.ratio * (dragDrawPreview.currentY - dragDrawPreview.startY);
                      return (
                        <g key={lvl.label}>
                          <line
                            x1={0}
                            y1={lvlY}
                            x2="100%"
                            y2={lvlY}
                            stroke={lvl.color}
                            strokeWidth={1.5}
                            strokeDasharray="3 3"
                          />
                          <text x="10" y={lvlY - 4} fill={lvl.color} fontSize="10" fontWeight="bold">
                            Fibo {lvl.label}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* 2.5 Thước đo (Measure Rubberband) */}
                {dragDrawPreview.tool === 'measure' && (
                  <g>
                    <rect
                      x={Math.min(dragDrawPreview.startX, dragDrawPreview.currentX)}
                      y={Math.min(dragDrawPreview.startY, dragDrawPreview.currentY)}
                      width={Math.abs(dragDrawPreview.currentX - dragDrawPreview.startX)}
                      height={Math.abs(dragDrawPreview.currentY - dragDrawPreview.startY)}
                      fill={dragDrawPreview.diff >= 0 ? 'rgba(5, 150, 105, 0.15)' : 'rgba(225, 29, 72, 0.15)'}
                      stroke={dragDrawPreview.diff >= 0 ? '#059669' : '#e11d48'}
                      strokeWidth={1.5}
                      strokeDasharray="4 2"
                    />
                    <g transform={`translate(${dragDrawPreview.currentX + 10}, ${dragDrawPreview.currentY})`}>
                      <rect x="0" y="-12" width="130" height="24" rx="4" fill="#0f172a" />
                      <text x="8" y="4" fill="#ffffff" fontSize="10" fontWeight="bold">
                        {dragDrawPreview.diff >= 0 ? '+' : ''}{fmt(dragDrawPreview.diff)} đ ({dragDrawPreview.pct >= 0 ? '+' : ''}{dragDrawPreview.pct.toFixed(2)}%)
                      </text>
                    </g>
                  </g>
                )}
              </g>
            )}

            {/* 2.6 Vòng bắt dính Chế độ Nam châm (Magnet Mode OHLC Snap Ring) */}
            {crosshairMagnet && magnetSnapPoint && magnetSnapPoint.x != null && magnetSnapPoint.y != null && (
              <g className="tv-magnet-snap-group" style={{ pointerEvents: 'none' }}>
                <circle
                  cx={magnetSnapPoint.x}
                  cy={magnetSnapPoint.y}
                  r="8"
                  fill="rgba(37, 99, 235, 0.16)"
                  stroke="#2563eb"
                  strokeWidth="2"
                />
                <circle cx={magnetSnapPoint.x} cy={magnetSnapPoint.y} r="3.5" fill="#2563eb" />
                <g
                  transform={`translate(${Math.min(
                    Math.max(95, magnetSnapPoint.x),
                    (chartViewportRef.current?.clientWidth || 700) - 115
                  )}, ${Math.max(24, magnetSnapPoint.y - 18)})`}
                >
                  <rect
                    x="-85"
                    y="-11"
                    width="170"
                    height="22"
                    rx="11"
                    fill="#1e3a8a"
                    stroke="#60a5fa"
                    strokeWidth="1.2"
                  />
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="10"
                    fontWeight="bold"
                  >
                    🧲 {magnetSnapPoint.snapLabel}: {fmt(magnetSnapPoint.price)} đ
                  </text>
                </g>
              </g>
            )}

            {/* 2.7 Huy hiệu Highlight & Nút [✕] trực tiếp trên Đường Chỉ Báo đang chọn (MA20, MA50, EMA20, Bollinger) */}
            {selectedIndicator && (
              <g className="tv-selected-indicator-overlay">
                {(() => {
                  const defaultPrices = {
                    ma20: latestIndicatorsRef.current.ma20,
                    ma50: latestIndicatorsRef.current.ma50,
                    ema20: latestIndicatorsRef.current.ema20,
                    bb: latestIndicatorsRef.current.bb?.middle,
                  };
                  const colors = {
                    ma20: '#f59e0b',
                    ma50: '#8b5cf6',
                    ema20: '#06b6d4',
                    bb: '#0284c7',
                  };
                  const names = {
                    ma20: 'MA20',
                    ma50: 'MA50',
                    ema20: 'EMA20',
                    bb: 'Bollinger (20,2)',
                  };
                  const p = indicatorBadgePos?.price ?? defaultPrices[selectedIndicator];
                  const yPos = getYFromPrice(p) ?? indicatorBadgePos?.y ?? 70;
                  const xPos = Math.min(
                    Math.max(150, indicatorBadgePos?.x ?? 240),
                    (chartViewportRef.current?.clientWidth || 650) - 140
                  );
                  const clr = colors[selectedIndicator] || '#2563eb';
                  const lbl = names[selectedIndicator] || selectedIndicator.toUpperCase();

                  return (
                    <g transform={`translate(${xPos}, ${yPos})`} style={{ pointerEvents: 'all' }}>
                      <circle cx="-78" cy="0" r="5" fill={clr} stroke="#ffffff" strokeWidth="1.5" />
                      <rect
                        x="-68"
                        y="-13"
                        width="136"
                        height="26"
                        rx="13"
                        fill="#0f172a"
                        stroke={clr}
                        strokeWidth="2"
                        filter="drop-shadow(0 3px 8px rgba(0,0,0,0.32))"
                      />
                      <text
                        x="-12"
                        y="4"
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="10.5"
                        fontWeight="bold"
                      >
                        {lbl}: {fmt(p)}
                      </text>
                      {/* Nút [✕] xóa nhanh đường chỉ báo */}
                      <g
                        transform="translate(52, 0)"
                        style={{ cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          removeIndicatorLine(selectedIndicator);
                        }}
                      >
                        <circle cx="0" cy="0" r="9.5" fill="#e11d48" />
                        <text
                          x="0"
                          y="3.5"
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="10"
                          fontWeight="bold"
                        >
                          ✕
                        </text>
                      </g>
                    </g>
                  );
                })()}
              </g>
            )}

            {/* 3. TƯƠNG TÁC CLICK HIGHLIGHT, HIỆN ICON [✕] XÓA TRỰC TIẾP & NẮM KÉO TỰ DO 2D / XOAY GÓC 360 ĐỘ */}
            {drawings.map((rawD) => {
              const d =
                draggingLineId === rawD.id && draggingLineObjRef.current
                  ? draggingLineObjRef.current
                  : rawD;
              if (!d.visible) return null;
              const isSelected = selectedDrawingId === d.id;
              const isHovered = hoveredLineId === d.id;
              const isDragging = draggingLineId === d.id;
              const isHighlighted = isSelected || isHovered || isDragging;
              const vw = chartViewportRef.current?.clientWidth || 720;

              // 3.1 Đường kẻ ngang (hline, resistance, support, price, alert)
              // Hỗ trợ: Kéo thân để di chuyển tự do + Kéo 2 chốt đầu trái/phải (p1/p2) để xoay góc nghiêng tùy thích!
              if (
                ['hline', 'resistance', 'support', 'price', 'alert'].includes(d.type) &&
                d.price != null
              ) {
                const y = getYFromPrice(d.price);
                if (y == null) return null;
                const badgeX = d.badgeX || Math.min(220, Math.round(vw * 0.35));
                const leftPivotX = Math.max(55, Math.round(vw * 0.14));
                const rightPivotX = Math.min(vw - 85, Math.round(vw * 0.82));

                return (
                  <g
                    key={d.id}
                    className={`tv-interactive-line-group ${isHovered ? 'hovered' : ''} ${
                      isDragging ? 'dragging' : ''
                    } ${isSelected ? 'selected' : ''}`}
                    onPointerEnter={() => !isDraggingLineRef.current && setHoveredLineId(d.id)}
                    onPointerLeave={() => !isDraggingLineRef.current && setHoveredLineId(null)}
                  >
                    {/* Đường bắt trúng chuột (18px hitbox dày để dễ click chọn & nắm kéo) */}
                    <line
                      x1={0}
                      y1={y}
                      x2="100%"
                      y2={y}
                      stroke="transparent"
                      strokeWidth={18}
                      style={{
                        cursor: d.locked ? 'pointer' : 'move',
                        pointerEvents: 'stroke',
                      }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                    />

                    {/* Vệt sáng Highlight + 2 Chốt Xoay Tự Do (Trái p1 & Phải p2) để bẻ góc nghiêng tùy ý */}
                    {isHighlighted && (
                      <>
                        <line
                          x1={0}
                          y1={y}
                          x2="100%"
                          y2={y}
                          stroke={d.color || '#2563eb'}
                          strokeWidth={isSelected ? 3.2 : 2.5}
                          strokeDasharray={isSelected ? 'none' : '6 3'}
                          opacity={isSelected ? 0.95 : 0.85}
                          style={{ pointerEvents: 'none' }}
                        />

                        {/* Chốt xoay đầu trái (p1): Nắm kéo để xoay nghiêng đường theo bất kỳ góc nào */}
                        {d.type !== 'alert' && (
                          <g
                            transform={`translate(${leftPivotX}, ${y})`}
                            style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                            onPointerDown={(e) => handleLinePointerDown(e, d, 'p1')}
                          >
                            <circle cx="0" cy="0" r="14" fill="transparent" />
                            <circle
                              cx="0"
                              cy="0"
                              r="6.5"
                              fill="#ffffff"
                              stroke={d.color || '#2563eb'}
                              strokeWidth="2.5"
                            />
                            <title>Kéo chốt đầu trái để xoay nghiêng đường tự do</title>
                          </g>
                        )}

                        {/* Chốt xoay đầu phải (p2): Nắm kéo để xoay nghiêng đường theo bất kỳ góc nào */}
                        {d.type !== 'alert' && (
                          <g
                            transform={`translate(${rightPivotX}, ${y})`}
                            style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                            onPointerDown={(e) => handleLinePointerDown(e, d, 'p2')}
                          >
                            <circle cx="0" cy="0" r="14" fill="transparent" />
                            <circle
                              cx="0"
                              cy="0"
                              r="6.5"
                              fill="#ffffff"
                              stroke={d.color || '#2563eb'}
                              strokeWidth="2.5"
                            />
                            <title>Kéo chốt đầu phải để xoay nghiêng đường tự do</title>
                          </g>
                        )}
                      </>
                    )}

                    {/* Cụm Huy hiệu Kéo Tự Do + Icon [✕] Xóa trực tiếp trên Line */}
                    {isHighlighted && (
                      <g transform={`translate(${badgeX}, ${y})`} style={{ pointerEvents: 'all' }}>
                        <g
                          style={{ cursor: d.locked ? 'pointer' : 'move' }}
                          onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                        >
                          <rect
                            x="-82"
                            y="-13"
                            width="164"
                            height="26"
                            rx="13"
                            fill="#0f172a"
                            stroke={d.color || '#2563eb'}
                            strokeWidth={isSelected ? '2' : '1.5'}
                            filter="drop-shadow(0 3px 6px rgba(0,0,0,0.28))"
                          />
                          <text
                            x="-12"
                            y="4"
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize="10.5"
                            fontWeight="bold"
                            fontFamily="system-ui, sans-serif"
                          >
                            {d.locked ? `🔒 ${d.title}: ${fmt(d.price)}` : `✥ ${d.title}: ${fmt(d.price)}`}
                          </text>
                        </g>

                        {/* Nút Icon [✕] xóa ngay đường này */}
                        <g
                          transform="translate(66, 0)"
                          style={{ cursor: 'pointer' }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteDrawing(d.id);
                          }}
                        >
                          <circle cx="0" cy="0" r="9.5" fill="#e11d48" />
                          <text
                            x="0"
                            y="3.5"
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize="10"
                            fontWeight="bold"
                          >
                            ✕
                          </text>
                        </g>
                      </g>
                    )}
                  </g>
                );
              }

              // 3.2 Đường xu hướng & Đường tự do 2 điểm (Trendline: p1 ➔ p2)
              // - Nắm kéo 2 đầu mút P1 hoặc P2: Xoay 360 độ, bẻ góc & co giãn tự do
              // - Nắm kéo thân giữa: Di chuyển tự do 2D (Trái / Phải / Lên / Xuống / Chéo)
              if (d.type === 'trendline' && d.p1 && d.p2) {
                const x1 = getXFromTime(d.p1.time);
                const y1 = getYFromPrice(d.p1.price);
                const x2 = getXFromTime(d.p2.time);
                const y2 = getYFromPrice(d.p2.price);
                if (x1 == null || y1 == null || x2 == null || y2 == null) return null;
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;

                return (
                  <g
                    key={d.id}
                    className={`tv-interactive-line-group ${isHovered ? 'hovered' : ''} ${
                      isDragging ? 'dragging' : ''
                    } ${isSelected ? 'selected' : ''}`}
                    onPointerEnter={() => !isDraggingLineRef.current && setHoveredLineId(d.id)}
                    onPointerLeave={() => !isDraggingLineRef.current && setHoveredLineId(null)}
                  >
                    {/* Đường hiển thị SVG sắc nét (hỗ trợ cả đường dốc thẳng đứng) */}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={d.color || '#2563eb'}
                      strokeWidth={isSelected ? 3.5 : isHighlighted ? 2.8 : d.lineWidth || 2}
                      strokeDasharray={
                        d.lineStyle === LineStyle.Dashed
                          ? '6 4'
                          : d.lineStyle === LineStyle.Dotted
                          ? '2 3'
                          : 'none'
                      }
                      style={{ pointerEvents: 'none' }}
                    />

                    {/* Hitbox dày 18px dọc theo Trendline để nắm kéo 2D tự do */}
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke="transparent"
                      strokeWidth={18}
                      style={{ cursor: d.locked ? 'pointer' : 'move', pointerEvents: 'stroke' }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                    />

                    {/* Chốt kéo & xoay tự do điểm đầu P1 (luôn tương tác ngay lần bấm đầu tiên) */}
                    <g
                      transform={`translate(${x1}, ${y1})`}
                      style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'p1')}
                    >
                      <circle cx="0" cy="0" r="16" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r={isHighlighted ? '7' : '4.5'}
                        fill="#ffffff"
                        stroke={d.color || '#2563eb'}
                        strokeWidth="2.5"
                      />
                    </g>

                    {/* Chốt kéo & xoay tự do điểm cuối P2 (luôn tương tác ngay lần bấm đầu tiên) */}
                    <g
                      transform={`translate(${x2}, ${y2})`}
                      style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'p2')}
                    >
                      <circle cx="0" cy="0" r="16" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r={isHighlighted ? '7' : '4.5'}
                        fill="#ffffff"
                        stroke={d.color || '#2563eb'}
                        strokeWidth="2.5"
                      />
                    </g>

                    {isHighlighted && (
                      <>
                        {/* Huy hiệu trung điểm (Nắm kéo 2D tự do) + Icon [✕] xóa ngay */}
                        <g transform={`translate(${midX}, ${midY - 18})`} style={{ pointerEvents: 'all' }}>
                          <g
                            style={{ cursor: d.locked ? 'pointer' : 'move' }}
                            onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                          >
                            <rect
                              x="-78"
                              y="-13"
                              width="156"
                              height="26"
                              rx="13"
                              fill="#0f172a"
                              stroke={d.color || '#2563eb'}
                              strokeWidth="1.8"
                            />
                            <text
                              x="-12"
                              y="4"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="10"
                              fontWeight="bold"
                            >
                              ✥ {fmt(d.p1.price)} ➔ {fmt(d.p2.price)}
                            </text>
                          </g>
                          <g
                            transform="translate(62, 0)"
                            style={{ cursor: 'pointer' }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteDrawing(d.id);
                            }}
                          >
                            <circle cx="0" cy="0" r="9.5" fill="#e11d48" />
                            <text
                              x="0"
                              y="3.5"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="10"
                              fontWeight="bold"
                            >
                              ✕
                            </text>
                          </g>
                        </g>
                      </>
                    )}
                  </g>
                );
              }

              // 3.3 Tia nằm ngang (Horizontal Ray)
              // - Kéo điểm gốc P1 hoặc thân tia: Di chuyển tự do cả Trái/Phải lẫn Lên/Xuống
              // - Kéo chốt xoay phải P2: Bẻ góc tia theo bất kỳ hướng nào
              if (d.type === 'hray' && d.p1) {
                const x1 = getXFromTime(d.p1.time) ?? 0;
                const y = getYFromPrice(d.p1.price ?? d.price);
                if (y == null) return null;
                const rightPivotX = Math.min(vw - 85, Math.max(x1 + 140, Math.round(vw * 0.82)));

                return (
                  <g
                    key={d.id}
                    className={`tv-interactive-line-group ${isHovered ? 'hovered' : ''} ${
                      isDragging ? 'dragging' : ''
                    } ${isSelected ? 'selected' : ''}`}
                    onPointerEnter={() => !isDraggingLineRef.current && setHoveredLineId(d.id)}
                    onPointerLeave={() => !isDraggingLineRef.current && setHoveredLineId(null)}
                  >
                    <line
                      x1={x1}
                      y1={y}
                      x2="100%"
                      y2={y}
                      stroke="transparent"
                      strokeWidth={18}
                      style={{ cursor: d.locked ? 'pointer' : 'move', pointerEvents: 'stroke' }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                    />
                    <g
                      transform={`translate(${x1}, ${y})`}
                      style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                      onPointerDown={(e) => handleLinePointerDown(e, d, 'p1')}
                    >
                      <circle cx="0" cy="0" r="15" fill="transparent" />
                      <circle
                        cx="0"
                        cy="0"
                        r={isHighlighted ? '7' : '4.5'}
                        fill="#ffffff"
                        stroke={d.color || '#2563eb'}
                        strokeWidth="2.5"
                      />
                    </g>
                    {isHighlighted && (
                      <>
                        <line
                          x1={x1}
                          y1={y}
                          x2="100%"
                          y2={y}
                          stroke={d.color || '#2563eb'}
                          strokeWidth={isSelected ? 3.2 : 2.5}
                          style={{ pointerEvents: 'none' }}
                        />
                        {/* Chốt xoay bên phải P2 để bẻ góc tia tự do */}
                        <g
                          transform={`translate(${rightPivotX}, ${y})`}
                          style={{ cursor: d.locked ? 'not-allowed' : 'grab', pointerEvents: 'all' }}
                          onPointerDown={(e) => handleLinePointerDown(e, d, 'p2')}
                        >
                          <circle cx="0" cy="0" r="15" fill="transparent" />
                          <circle
                            cx="0"
                            cy="0"
                            r="6.5"
                            fill="#ffffff"
                            stroke={d.color || '#2563eb'}
                            strokeWidth="2.5"
                          />
                        </g>
                        <g transform={`translate(${Math.max(140, x1 + 95)}, ${y})`} style={{ pointerEvents: 'all' }}>
                          <g
                            style={{ cursor: d.locked ? 'pointer' : 'move' }}
                            onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                          >
                            <rect
                              x="-72"
                              y="-13"
                              width="144"
                              height="26"
                              rx="13"
                              fill="#0f172a"
                              stroke={d.color || '#2563eb'}
                              strokeWidth="1.8"
                            />
                            <text
                              x="-12"
                              y="4"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="10"
                              fontWeight="bold"
                            >
                              ✥ Tia: {fmt(d.price)}
                            </text>
                          </g>
                          <g
                            transform="translate(56, 0)"
                            style={{ cursor: 'pointer' }}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteDrawing(d.id);
                            }}
                          >
                            <circle cx="0" cy="0" r="9.5" fill="#e11d48" />
                            <text
                              x="0"
                              y="3.5"
                              textAnchor="middle"
                              fill="#ffffff"
                              fontSize="10"
                              fontWeight="bold"
                            >
                              ✕
                            </text>
                          </g>
                        </g>
                      </>
                    )}
                  </g>
                );
              }

              // 3.4 Thoái lui Fibonacci (7 mức Fibo: kéo biên 0% hoặc 100% để co giãn tự do, kéo giữa để di chuyển cả cụm)
              if (d.type === 'fibo' && d.fiboLevels && d.fiboLevels.length > 0) {
                const midLvl = d.fiboLevels[3] || d.fiboLevels[0];
                const midY = getYFromPrice(midLvl?.price);
                const fiboBadgeX = d.badgeX || 195;

                return (
                  <g
                    key={d.id}
                    className={`tv-interactive-line-group ${isHovered ? 'hovered' : ''} ${
                      isDragging ? 'dragging' : ''
                    } ${isSelected ? 'selected' : ''}`}
                    onPointerEnter={() => !isDraggingLineRef.current && setHoveredLineId(d.id)}
                    onPointerLeave={() => !isDraggingLineRef.current && setHoveredLineId(null)}
                  >
                    {d.fiboLevels.map((lvl, idx) => {
                      const ly = getYFromPrice(lvl.price);
                      if (ly == null) return null;
                      const isTopBound = idx === 0;
                      const isBottomBound = idx === d.fiboLevels.length - 1;
                      const hType = isTopBound ? 'p1' : isBottomBound ? 'p2' : 'line';

                      return (
                        <g key={lvl.label}>
                          <line
                            x1={0}
                            y1={ly}
                            x2="100%"
                            y2={ly}
                            stroke="transparent"
                            strokeWidth={14}
                            style={{
                              cursor: d.locked ? 'pointer' : isTopBound || isBottomBound ? 'ns-resize' : 'move',
                              pointerEvents: 'stroke',
                            }}
                            onPointerDown={(e) => handleLinePointerDown(e, d, hType)}
                          />
                          {isHighlighted && (
                            <line
                              x1={0}
                              y1={ly}
                              x2="100%"
                              y2={ly}
                              stroke={lvl.color}
                              strokeWidth={isSelected ? 2.6 : 2}
                              style={{ pointerEvents: 'none' }}
                            />
                          )}
                        </g>
                      );
                    })}
                    {isHighlighted && midY != null && (
                      <g transform={`translate(${fiboBadgeX}, ${midY})`} style={{ pointerEvents: 'all' }}>
                        <g
                          style={{ cursor: d.locked ? 'pointer' : 'move' }}
                          onPointerDown={(e) => handleLinePointerDown(e, d, 'line')}
                        >
                          <rect
                            x="-85"
                            y="-13"
                            width="170"
                            height="26"
                            rx="13"
                            fill="#0f172a"
                            stroke="#06b6d4"
                            strokeWidth="2"
                          />
                          <text
                            x="-12"
                            y="4"
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize="10"
                            fontWeight="bold"
                          >
                            ↕ {d.title}
                          </text>
                        </g>
                        <g
                          transform="translate(68, 0)"
                          style={{ cursor: 'pointer' }}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteDrawing(d.id);
                          }}
                        >
                          <circle cx="0" cy="0" r="9.5" fill="#e11d48" />
                          <text
                            x="0"
                            y="3.5"
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize="10"
                            fontWeight="bold"
                          >
                            ✕
                          </text>
                        </g>
                      </g>
                    )}
                  </g>
                );
              }

              return null;
            })}
          </svg>

          {/* FLOATING QUICK LINE TOOLBAR */}
          {activeDrawing && (
            <div className="tv-floating-quick-bar" role="toolbar" aria-label="Thanh chỉnh nhanh đường vẽ">
              <div className="tv-fqb-info">
                <span
                  className="tv-fqb-dot"
                  style={{ backgroundColor: activeDrawing.color || '#2563eb' }}
                />
                <span className="tv-fqb-title">{activeDrawing.title}</span>
                {activeDrawing.price != null && (
                  <span className="tv-fqb-price">{fmt(activeDrawing.price)} đ</span>
                )}
              </div>

              {/* Nút tăng/giảm giá nhanh */}
              {activeDrawing.price != null && !activeDrawing.locked && (
                <div className="tv-fqb-steps" title="Điều chỉnh mức giá nhanh">
                  <button
                    className="tv-fqb-step-btn"
                    onClick={() => updateDrawingPrice(activeDrawing.id, activeDrawing.price - 100)}
                    title="Giảm 100đ"
                  >
                    -100
                  </button>
                  <button
                    className="tv-fqb-step-btn"
                    onClick={() => updateDrawingPrice(activeDrawing.id, activeDrawing.price + 100)}
                    title="Tăng 100đ"
                  >
                    +100
                  </button>
                </div>
              )}

              {/* Bảng chọn màu nhanh */}
              {!activeDrawing.locked && (
                <div className="tv-fqb-colors" title="Đổi màu sắc">
                  {LINE_COLORS.slice(0, 5).map((c) => (
                    <button
                      key={c.hex}
                      className={`tv-fqb-color-btn ${activeDrawing.color === c.hex ? 'active' : ''}`}
                      style={{ backgroundColor: c.hex }}
                      onClick={() => updateDrawingColor(activeDrawing.id, c.hex)}
                      title={c.name}
                    />
                  ))}
                </div>
              )}

              {/* Chọn kiểu nét */}
              {!activeDrawing.locked && (
                <div className="tv-fqb-styles" title="Kiểu đường kẻ">
                  <button
                    className={`tv-fqb-style-btn ${activeDrawing.lineStyle === LineStyle.Solid ? 'active' : ''}`}
                    onClick={() => updateDrawingStyle(activeDrawing.id, LineStyle.Solid)}
                    title="Nét liền"
                  >
                    Liền
                  </button>
                  <button
                    className={`tv-fqb-style-btn ${activeDrawing.lineStyle === LineStyle.Dashed ? 'active' : ''}`}
                    onClick={() => updateDrawingStyle(activeDrawing.id, LineStyle.Dashed)}
                    title="Nét đứt"
                  >
                    Đứt
                  </button>
                  <button
                    className={`tv-fqb-style-btn ${activeDrawing.lineStyle === LineStyle.Dotted ? 'active' : ''}`}
                    onClick={() => updateDrawingStyle(activeDrawing.id, LineStyle.Dotted)}
                    title="Nét chấm"
                  >
                    Chấm
                  </button>
                </div>
              )}

              <div className="tv-fqb-divider"></div>

              {/* Ẩn / Hiện */}
              <button
                className={`tv-fqb-icon-btn ${!activeDrawing.visible ? 'is-muted' : ''}`}
                onClick={() => toggleDrawingVisibility(activeDrawing.id)}
                title={activeDrawing.visible ? 'Ẩn đường vẽ' : 'Hiện đường vẽ'}
              >
                {activeDrawing.visible ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                )}
              </button>

              {/* Khóa / Mở khóa */}
              <button
                className={`tv-fqb-icon-btn ${activeDrawing.locked ? 'is-locked' : ''}`}
                onClick={() => toggleDrawingLock(activeDrawing.id)}
                title={activeDrawing.locked ? 'Mở khóa đường kẻ' : 'Khóa đường kẻ (chống xóa/sửa)'}
              >
                {activeDrawing.locked ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" />
                  </svg>
                )}
              </button>

              {/* Nhân bản */}
              <button
                className="tv-fqb-icon-btn"
                onClick={() => duplicateDrawing(activeDrawing.id)}
                title="Nhân bản đường vẽ (+1% giá)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              </button>

              {/* Xóa đường */}
              <button
                className="tv-fqb-icon-btn btn-trash"
                onClick={() => deleteDrawing(activeDrawing.id)}
                title="Xóa đường vẽ này"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                </svg>
              </button>

              {/* Mở toàn bộ bảng điều khiển */}
              <button
                className="tv-fqb-btn-more"
                onClick={() => setShowLineInspector(true)}
                title="Mở bảng Quản lý chi tiết"
              >
                Chi tiết ⚙
              </button>

              {/* Đóng quick bar */}
              <button
                className="tv-fqb-close"
                onClick={() => setSelectedDrawingId(null)}
                title="Đóng thanh chỉnh nhanh (Esc)"
              >
                ✕
              </button>
            </div>
          )}

          {/* User Guide Popover / Modal */}
          {showGuide && (
            <div className="tv-tools-guide-card" role="dialog" aria-label="Hướng dẫn sử dụng công cụ vẽ">
              <div className="tv-tg-header">
                <span className="tv-tg-title">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                    <line x1="12" y1="17" x2="12.01" y2="17" strokeWidth="2.5" />
                  </svg>
                  Hướng dẫn Kéo Thả & Vẽ Trực Tiếp Chuẩn TradingView
                </span>
                <button
                  className="tv-tg-close"
                  onClick={() => setShowGuide(false)}
                  title="Đóng hướng dẫn (Esc)"
                >
                  ✕
                </button>
              </div>

              <div className="tv-tg-content">
                <div className="tv-tg-section">
                  <div className="tv-tg-sec-title">🖱️ Kéo thả vẽ trực tiếp (Drag-to-Draw)</div>
                  <div className="tv-tg-item">
                    <div className="tv-tg-tool-icon" style={{ color: '#2563eb' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="4" y1="19" x2="20" y2="5" />
                      </svg>
                    </div>
                    <div className="tv-tg-desc">
                      <strong>Nhấn giữ & Kéo thả:</strong> Chọn bất kỳ công cụ nào (*Đường ngang*, *Kháng cự*, *Hỗ trợ*, *Đường xu hướng*, *Fibonacci*, *Thước đo*), sau đó <strong>nhấn chuột xuống và kéo rê trên màn hình</strong> — đường vẽ sẽ co giãn xem trước trực tiếp theo tay bạn và tạo ngay khi thả chuột!
                    </div>
                  </div>

                  <div className="tv-tg-item">
                    <div className="tv-tg-tool-icon" style={{ color: '#059669' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0" />
                        <path d="M14 10V4a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2" />
                      </svg>
                    </div>
                    <div className="tv-tg-desc">
                      <strong>Nắm kéo đổi giá (Drag-to-Move):</strong> Rê chuột lên bất kỳ đường vẽ nào có sẵn trên biểu đồ, con trỏ sẽ đổi thành <code>↕ Nắm kéo</code>. Bạn có thể <strong>bấm giữ và kéo đường kẻ lên/xuống trực tiếp</strong> để đổi mức giá tại chỗ!
                    </div>
                  </div>
                </div>

                <div className="tv-tg-section">
                  <div className="tv-tg-sec-title">📈 Công cụ vẽ kỹ thuật chuyên sâu</div>
                  <div className="tv-tg-item">
                    <div className="tv-tg-tool-icon" style={{ color: '#8b5cf6' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="3" y1="4" x2="21" y2="4" /><line x1="3" y1="12" x2="21" y2="12" strokeDasharray="2 2" /><line x1="3" y1="20" x2="21" y2="20" />
                      </svg>
                    </div>
                    <div className="tv-tg-desc">
                      <strong>Thoái lui Fibonacci:</strong> Kéo chuột từ Đỉnh xuống Đáy để tự động tính 7 tỷ lệ vàng (`0%`, `23.6%`, `38.2%`, `50%`, `61.8%`, `78.6%`, `100%`).
                    </div>
                  </div>

                  <div className="tv-tg-item">
                    <div className="tv-tg-tool-icon">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="5" y1="12" x2="21" y2="12" /><circle cx="5" cy="12" r="2.5" fill="currentColor" />
                      </svg>
                    </div>
                    <div className="tv-tg-desc">
                      <strong>Tia nằm ngang (Horizontal Ray):</strong> Kéo từ cây nến bắt đầu để chiếu tia giá vô tận về tương lai.
                    </div>
                  </div>
                </div>
              </div>

              <div className="tv-tg-footer">
                <span>💡 <strong>Mẹo:</strong> Bấm phím <code>Escape (Esc)</code> bất kỳ lúc nào để hủy thao tác hoặc trở về con trỏ chuột.</span>
              </div>
            </div>
          )}

          {/* Floating Action Bar when a drawing tool is currently active */}
          {activeTool !== 'cursor' && activeTool !== 'hand' && (
            <div className="tv-floating-tool-bar" role="status">
              <div className="tv-ftb-info">
                <span className="tv-ftb-badge">
                  {activeTool === 'brush' && 'Bút vẽ tự do (Brush)'}
                  {activeTool === 'hline' && 'Đường kẻ ngang (Drag-to-Draw)'}
                  {activeTool === 'trendline' && 'Đường xu hướng (Drag-to-Draw)'}
                  {activeTool === 'hray' && 'Tia nằm ngang (Drag-to-Draw)'}
                  {activeTool === 'fibo' && 'Thoái lui Fibonacci (Drag-to-Draw)'}
                  {activeTool === 'resistance' && 'Mức Kháng cự (Drag-to-Draw)'}
                  {activeTool === 'support' && 'Mức Hỗ trợ (Drag-to-Draw)'}
                  {activeTool === 'alert' && 'Đặt cảnh báo giá (Drag-to-Draw)'}
                  {activeTool === 'measure' && 'Thước đo biên độ (Drag-to-Draw)'}
                </span>
                <span className="tv-ftb-guide">
                  💡 Nhấn giữ và KÉO THẢ chuột trực tiếp trên biểu đồ
                </span>
              </div>

              {/* Color picker for custom lines */}
              {(activeTool === 'trendline' || activeTool === 'hline' || activeTool === 'hray') && (
                <div className="tv-ftb-colors" title="Chọn màu sắc đường kẻ">
                  {LINE_COLORS.slice(0, 5).map((c) => (
                    <button
                      key={c.hex}
                      className={`tv-ftb-color-btn ${drawingColor === c.hex ? 'selected' : ''}`}
                      style={{ backgroundColor: c.hex }}
                      onClick={() => setDrawingColor(c.hex)}
                      aria-label={`Màu ${c.name}`}
                    />
                  ))}
                </div>
              )}

              {/* Line style picker */}
              {(activeTool === 'trendline' || activeTool === 'hline' || activeTool === 'hray') && (
                <div className="tv-ftb-styles" title="Kiểu đường kẻ">
                  <button
                    className={`tv-ftb-style-btn ${drawingStyle === LineStyle.Solid ? 'active' : ''}`}
                    onClick={() => setDrawingStyle(LineStyle.Solid)}
                  >
                    Liền
                  </button>
                  <button
                    className={`tv-ftb-style-btn ${drawingStyle === LineStyle.Dashed ? 'active' : ''}`}
                    onClick={() => setDrawingStyle(LineStyle.Dashed)}
                  >
                    Đứt
                  </button>
                  <button
                    className={`tv-ftb-style-btn ${drawingStyle === LineStyle.Dotted ? 'active' : ''}`}
                    onClick={() => setDrawingStyle(LineStyle.Dotted)}
                  >
                    Chấm
                  </button>
                </div>
              )}

              <button
                className="tv-ftb-close-btn"
                onClick={() => selectTool('cursor')}
                title="Hủy thao tác vẽ (phím Esc)"
              >
                ✕ Thoát (Esc)
              </button>
            </div>
          )}

          {/* Interactive Measure Result Overlay Card */}
          {measureResult && (
            <div className="tv-measure-card" role="dialog" aria-label="Kết quả đo lường">
              <div className="tv-mc-header">
                <span className="tv-mc-title">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M2 12h20M2 7v10M22 7v10M7 9v6M12 10v4M17 9v6" />
                  </svg>
                  Thước đo: {measureResult.t1} ➔ {measureResult.t2}
                </span>
                <button
                  className="tv-mc-close"
                  onClick={() => setMeasureResult(null)}
                  title="Đóng kết quả đo"
                >
                  ✕
                </button>
              </div>
              <div className="tv-mc-body">
                <div className="tv-mc-stat">
                  <span className="tv-mc-lbl">Biên độ giá:</span>
                  <span className={`tv-mc-val ${measureResult.isUp ? 'c-up' : 'c-down'}`}>
                    {measureResult.diff > 0 ? '+' : ''}{fmt(measureResult.diff)} đ ({measureResult.pct > 0 ? '+' : ''}{measureResult.pct.toFixed(2)}%)
                  </span>
                </div>
                <div className="tv-mc-stat">
                  <span className="tv-mc-lbl">Khoảng thời gian:</span>
                  <span className="tv-mc-val">{measureResult.bars} phiên giao dịch</span>
                </div>
                <div className="tv-mc-stat">
                  <span className="tv-mc-lbl">Tổng KL khớp:</span>
                  <span className="tv-mc-val">{fmtVol(measureResult.volume)} CP</span>
                </div>
                <div className="tv-mc-stat">
                  <span className="tv-mc-lbl">Mức giá:</span>
                  <span className="tv-mc-val">{fmt(measureResult.p1)} đ ➔ {fmt(measureResult.p2)} đ</span>
                </div>
              </div>
            </div>
          )}

          {priceHistory.length === 0 && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: '0.82rem', background: 'rgba(255,255,255,0.85)', zIndex: 10 }}>
              Đang đồng bộ dữ liệu {stock?.ticker}...
            </div>
          )}
        </div>

        {/* 5. 🗂️ LINE INSPECTOR DRAWER / PANEL */}
        {showLineInspector && (
          <aside className="tv-line-inspector-drawer" aria-label="Bảng quản lý đường vẽ kỹ thuật">
            <div className="tv-lid-header">
              <div className="tv-lid-title-wrap">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2">
                  <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
                  <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" />
                </svg>
                <span className="tv-lid-title">Quản lý đường & chỉ báo</span>
                <span className="tv-lid-badge">
                  {drawings.length + Object.values(activeIndicators).filter(Boolean).length}
                </span>
              </div>
              <div className="tv-lid-actions">
                {drawings.length > 0 && (
                  <button
                    className="tv-lid-btn-clean"
                    onClick={clearAllLines}
                    title="Xóa các đường vẽ chưa khóa"
                  >
                    Xóa tất cả
                  </button>
                )}
                <button
                  className="tv-lid-btn-close"
                  onClick={() => setShowLineInspector(false)}
                  title="Đóng bảng quản lý"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Khu vực Quản lý nhanh 5 Đường Chỉ Báo Kỹ Thuật (MA20, MA50, EMA20, Bollinger, Khối lượng) */}
            <div className="tv-lid-indicators-sec">
              <div className="tv-lid-sec-caption">📈 ĐƯỜNG CHỈ BÁO KỸ THUẬT</div>
              <div className="tv-lid-ind-list">
                {[
                  {
                    key: 'ma20',
                    name: 'Đường MA20 (SMA 20)',
                    color: '#f59e0b',
                    val: latestIndicatorsRef.current.ma20
                      ? `${fmt(latestIndicatorsRef.current.ma20)} đ`
                      : 'Đang bật',
                  },
                  {
                    key: 'ma50',
                    name: 'Đường MA50 (SMA 50)',
                    color: '#8b5cf6',
                    val: latestIndicatorsRef.current.ma50
                      ? `${fmt(latestIndicatorsRef.current.ma50)} đ`
                      : 'Đang bật',
                  },
                  {
                    key: 'ema20',
                    name: 'Đường EMA20 (Lũy thừa)',
                    color: '#06b6d4',
                    val: latestIndicatorsRef.current.ema20
                      ? `${fmt(latestIndicatorsRef.current.ema20)} đ`
                      : 'Đang bật',
                  },
                  {
                    key: 'bb',
                    name: 'Dải Bollinger Bands (20, 2)',
                    color: '#0284c7',
                    val: latestIndicatorsRef.current.bb
                      ? `${fmt(latestIndicatorsRef.current.bb.upper)} / ${fmt(
                          latestIndicatorsRef.current.bb.lower
                        )}`
                      : 'Đang bật',
                  },
                  {
                    key: 'volume',
                    name: 'Biểu đồ Cột Khối lượng',
                    color: '#059669',
                    val: fmtVol(lastCandleRef.current?.volume ?? stock?.volume),
                  },
                ].map((ind) => {
                  const isOn = activeIndicators[ind.key];
                  const isIndSelected = selectedIndicator === ind.key;
                  return (
                    <div
                      key={ind.key}
                      className={`tv-lid-ind-row ${isOn ? 'is-on' : 'is-off'} ${
                        isIndSelected ? 'is-selected' : ''
                      }`}
                      onClick={() => {
                        if (isOn && ind.key !== 'volume') {
                          setSelectedIndicator((prev) => (prev === ind.key ? null : ind.key));
                          setSelectedDrawingId(null);
                        } else {
                          setActiveIndicators((prev) => ({ ...prev, [ind.key]: !prev[ind.key] }));
                        }
                      }}
                    >
                      <div className="tv-lid-ind-left">
                        <span
                          className="tv-lid-color-pip"
                          style={{ backgroundColor: isOn ? ind.color : '#cbd5e1' }}
                        />
                        <div className="tv-lid-text-group">
                          <span className="tv-lid-item-title">{ind.name}</span>
                          <span className="tv-lid-item-sub">
                            {isOn ? ind.val : 'Đang tắt — Bấm để bật'}
                          </span>
                        </div>
                      </div>
                      <div className="tv-lid-item-actions" onClick={(e) => e.stopPropagation()}>
                        {isOn ? (
                          <button
                            type="button"
                            className="tv-lid-action-btn btn-del"
                            onClick={() => removeIndicatorLine(ind.key)}
                            title={`Xóa / Tắt ${ind.name}`}
                          >
                            ✕
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="tv-lid-action-btn"
                            onClick={() =>
                              setActiveIndicators((prev) => ({ ...prev, [ind.key]: true }))
                            }
                            title={`Bật ${ind.name}`}
                          >
                            + Bật
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Filter Tabs */}
            <div className="tv-lid-tabs">
              <button
                className={`tv-lid-tab ${inspectorFilter === 'all' ? 'active' : ''}`}
                onClick={() => setInspectorFilter('all')}
              >
                Tất cả ({drawings.length})
              </button>
              <button
                className={`tv-lid-tab ${inspectorFilter === 'level' ? 'active' : ''}`}
                onClick={() => setInspectorFilter('level')}
              >
                Mức giá ({drawings.filter(d => ['hline', 'resistance', 'support', 'price'].includes(d.type)).length})
              </button>
              <button
                className={`tv-lid-tab ${inspectorFilter === 'trend' ? 'active' : ''}`}
                onClick={() => setInspectorFilter('trend')}
              >
                Xu hướng ({drawings.filter(d => ['trendline', 'hray'].includes(d.type)).length})
              </button>
              <button
                className={`tv-lid-tab ${inspectorFilter === 'fibo' ? 'active' : ''}`}
                onClick={() => setInspectorFilter('fibo')}
              >
                Fibo ({drawings.filter(d => d.type === 'fibo').length})
              </button>
              <button
                className={`tv-lid-tab ${inspectorFilter === 'alert' ? 'active' : ''}`}
                onClick={() => setInspectorFilter('alert')}
              >
                Cảnh báo ({drawings.filter(d => d.type === 'alert').length})
              </button>
            </div>

            {/* Drawings List */}
            <div className="tv-lid-list">
              {filteredDrawings.length === 0 ? (
                <div className="tv-lid-empty">
                  <div className="tv-lid-empty-icon">📐</div>
                  <div className="tv-lid-empty-title">Chưa có đường vẽ tùy chỉnh</div>
                  <p className="tv-lid-empty-desc">
                    Bạn có thể <strong>nhấn chuột và kéo thả trực tiếp</strong> trên biểu đồ để kẻ nhanh hoặc dùng các nút bên dưới.
                  </p>
                  <div className="tv-lid-quick-btns">
                    <button className="tv-lid-qb btn-res" onClick={() => addResistanceLine()}>
                      + Kháng cự
                    </button>
                    <button className="tv-lid-qb btn-sup" onClick={() => addSupportLine()}>
                      + Hỗ trợ
                    </button>
                    <button className="tv-lid-qb btn-prc" onClick={() => addCurrentPriceLine()}>
                      + Giá hiện tại
                    </button>
                    <button className="tv-lid-qb btn-alt" onClick={() => selectTool('alert')}>
                      + Cảnh báo giá
                    </button>
                  </div>
                </div>
              ) : (
                filteredDrawings.map((d) => {
                  const isSelected = selectedDrawingId === d.id;
                  return (
                    <div
                      key={d.id}
                      className={`tv-lid-item ${isSelected ? 'is-selected' : ''} ${!d.visible ? 'is-hidden' : ''}`}
                    >
                      {/* Item Main Row */}
                      <div
                        className="tv-lid-item-header"
                        onClick={() => {
                          setSelectedDrawingId(isSelected ? null : d.id);
                          setSelectedIndicator(null);
                        }}
                      >
                        <div className="tv-lid-item-info">
                          <span
                            className="tv-lid-color-pip"
                            style={{ backgroundColor: d.color || '#2563eb' }}
                          />
                          <div className="tv-lid-text-group">
                            <span className="tv-lid-item-title">
                              {d.title}
                              {d.locked && <span className="tv-lid-tag-lock">🔒</span>}
                              {d.alertTriggered && <span className="tv-lid-tag-alert">🔔 Đã chạm</span>}
                            </span>
                            <span className="tv-lid-item-sub">
                              {d.type === 'fibo'
                                ? `7 mức thoái lui (${fmt(d.fiboHigh)} - ${fmt(d.fiboLow)})`
                                : d.type === 'trendline' && d.p1 && d.p2
                                ? `${fmt(d.p1.price)} đ ➔ ${fmt(d.p2.price)} đ`
                                : d.price != null
                                ? `${fmt(d.price)} đ · ${d.createdAt || ''}`
                                : d.createdAt || ''}
                            </span>
                          </div>
                        </div>

                        {/* Row Quick Action Buttons */}
                        <div className="tv-lid-item-actions" onClick={(e) => e.stopPropagation()}>
                          <button
                            className={`tv-lid-action-btn ${!d.visible ? 'active' : ''}`}
                            onClick={() => toggleDrawingVisibility(d.id)}
                            title={d.visible ? 'Ẩn đường vẽ' : 'Hiện đường vẽ'}
                          >
                            {d.visible ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />
                              </svg>
                            ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" />
                              </svg>
                            )}
                          </button>

                          <button
                            className={`tv-lid-action-btn ${d.locked ? 'active' : ''}`}
                            onClick={() => toggleDrawingLock(d.id)}
                            title={d.locked ? 'Mở khóa' : 'Khóa đường'}
                          >
                            {d.locked ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                              </svg>
                            ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 9.9-1" />
                              </svg>
                            )}
                          </button>

                          <button
                            className="tv-lid-action-btn"
                            onClick={() => duplicateDrawing(d.id)}
                            title="Nhân bản đường kẻ"
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                          </button>

                          <button
                            className="tv-lid-action-btn btn-del"
                            onClick={() => deleteDrawing(d.id)}
                            title="Xóa đường vẽ (Delete)"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      {/* Expanded In-Depth Line Editor Panel */}
                      {isSelected && (
                        <div className="tv-lid-editor" onClick={(e) => e.stopPropagation()}>
                          {/* Chỉnh giá Điểm 1 & Điểm 2 riêng cho Trendline */}
                          {d.type === 'trendline' && d.p1 && d.p2 && (
                            <>
                              <div className="tv-led-row">
                                <span className="tv-led-label">Điểm đầu P1 ({d.p1.time}):</span>
                                <div className="tv-led-price-box">
                                  <input
                                    type="number"
                                    className="tv-led-input-price"
                                    value={d.p1.price}
                                    step="100"
                                    disabled={d.locked}
                                    onChange={(e) => updateTrendlinePoint(d.id, 'p1', e.target.value)}
                                  />
                                  {!d.locked && (
                                    <div className="tv-led-price-steppers">
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateTrendlinePoint(d.id, 'p1', d.p1.price - 100)}
                                      >
                                        -100
                                      </button>
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateTrendlinePoint(d.id, 'p1', d.p1.price + 100)}
                                      >
                                        +100
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="tv-led-row">
                                <span className="tv-led-label">Điểm cuối P2 ({d.p2.time}):</span>
                                <div className="tv-led-price-box">
                                  <input
                                    type="number"
                                    className="tv-led-input-price"
                                    value={d.p2.price}
                                    step="100"
                                    disabled={d.locked}
                                    onChange={(e) => updateTrendlinePoint(d.id, 'p2', e.target.value)}
                                  />
                                  {!d.locked && (
                                    <div className="tv-led-price-steppers">
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateTrendlinePoint(d.id, 'p2', d.p2.price - 100)}
                                      >
                                        -100
                                      </button>
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateTrendlinePoint(d.id, 'p2', d.p2.price + 100)}
                                      >
                                        +100
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </>
                          )}

                          {/* Chỉnh biên Đỉnh & Đáy riêng cho Fibonacci */}
                          {d.type === 'fibo' && (
                            <>
                              <div className="tv-led-row">
                                <span className="tv-led-label">Đỉnh Fibo (0%):</span>
                                <div className="tv-led-price-box">
                                  <input
                                    type="number"
                                    className="tv-led-input-price"
                                    value={d.fiboHigh || d.price}
                                    step="100"
                                    disabled={d.locked}
                                    onChange={(e) => updateFiboBounds(d.id, e.target.value, d.fiboLow)}
                                  />
                                  {!d.locked && (
                                    <div className="tv-led-price-steppers">
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateFiboBounds(d.id, (d.fiboHigh || d.price) - 200, d.fiboLow)}
                                      >
                                        -200
                                      </button>
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateFiboBounds(d.id, (d.fiboHigh || d.price) + 200, d.fiboLow)}
                                      >
                                        +200
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="tv-led-row">
                                <span className="tv-led-label">Đáy Fibo (100%):</span>
                                <div className="tv-led-price-box">
                                  <input
                                    type="number"
                                    className="tv-led-input-price"
                                    value={d.fiboLow || d.price}
                                    step="100"
                                    disabled={d.locked}
                                    onChange={(e) => updateFiboBounds(d.id, d.fiboHigh, e.target.value)}
                                  />
                                  {!d.locked && (
                                    <div className="tv-led-price-steppers">
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateFiboBounds(d.id, d.fiboHigh, (d.fiboLow || d.price) - 200)}
                                      >
                                        -200
                                      </button>
                                      <button
                                        className="tv-led-step-btn"
                                        onClick={() => updateFiboBounds(d.id, d.fiboHigh, (d.fiboLow || d.price) + 200)}
                                      >
                                        +200
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </>
                          )}

                          {/* Chỉnh mức giá cho đường ngang & tia ngang */}
                          {d.price != null && d.type !== 'trendline' && d.type !== 'fibo' && (
                            <div className="tv-led-row">
                              <span className="tv-led-label">Mức giá (VNĐ):</span>
                              <div className="tv-led-price-box">
                                <input
                                  type="number"
                                  className="tv-led-input-price"
                                  value={d.price}
                                  step="100"
                                  disabled={d.locked}
                                  onChange={(e) => updateDrawingPrice(d.id, e.target.value)}
                                />
                                {!d.locked && (
                                  <div className="tv-led-price-steppers">
                                    <button
                                      className="tv-led-step-btn"
                                      onClick={() => updateDrawingPrice(d.id, d.price - 500)}
                                      title="Giảm 500đ"
                                    >
                                      -500
                                    </button>
                                    <button
                                      className="tv-led-step-btn"
                                      onClick={() => updateDrawingPrice(d.id, d.price - 100)}
                                      title="Giảm 100đ"
                                    >
                                      -100
                                    </button>
                                    <button
                                      className="tv-led-step-btn"
                                      onClick={() => updateDrawingPrice(d.id, d.price + 100)}
                                      title="Tăng 100đ"
                                    >
                                      +100
                                    </button>
                                    <button
                                      className="tv-led-step-btn"
                                      onClick={() => updateDrawingPrice(d.id, d.price + 500)}
                                      title="Tăng 500đ"
                                    >
                                      +500
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="tv-led-row">
                            <span className="tv-led-label">Tên nhãn:</span>
                            <input
                              type="text"
                              className="tv-led-input-text"
                              value={d.title}
                              disabled={d.locked}
                              onChange={(e) => updateDrawingTitle(d.id, e.target.value)}
                              placeholder="Nhập tên nhãn (ví dụ: Cản MA200, Đáy cũ...)"
                            />
                          </div>

                          {!d.locked && (
                            <div className="tv-led-row">
                              <span className="tv-led-label">Màu sắc:</span>
                              <div className="tv-led-colors">
                                {LINE_COLORS.map((c) => (
                                  <button
                                    key={c.hex}
                                    className={`tv-led-color-swatch ${d.color === c.hex ? 'active' : ''}`}
                                    style={{ backgroundColor: c.hex }}
                                    onClick={() => updateDrawingColor(d.id, c.hex)}
                                    title={c.name}
                                  />
                                ))}
                              </div>
                            </div>
                          )}

                          {!d.locked && d.type !== 'fibo' && (
                            <div className="tv-led-row">
                              <span className="tv-led-label">Kiểu nét:</span>
                              <div className="tv-led-styles">
                                <button
                                  className={`tv-led-style-btn ${d.lineStyle === LineStyle.Solid ? 'active' : ''}`}
                                  onClick={() => updateDrawingStyle(d.id, LineStyle.Solid, d.lineWidth)}
                                >
                                  Nét liền
                                </button>
                                <button
                                  className={`tv-led-style-btn ${d.lineStyle === LineStyle.Dashed ? 'active' : ''}`}
                                  onClick={() => updateDrawingStyle(d.id, LineStyle.Dashed, d.lineWidth)}
                                >
                                  Nét đứt
                                </button>
                                <button
                                  className={`tv-led-style-btn ${d.lineStyle === LineStyle.Dotted ? 'active' : ''}`}
                                  onClick={() => updateDrawingStyle(d.id, LineStyle.Dotted, d.lineWidth)}
                                >
                                  Nét chấm
                                </button>
                              </div>
                            </div>
                          )}

                          {!d.locked && d.type !== 'fibo' && (
                            <div className="tv-led-row">
                              <span className="tv-led-label">Độ dày:</span>
                              <div className="tv-led-widths">
                                {[1, 2, 3, 4].map((w) => (
                                  <button
                                    key={w}
                                    className={`tv-led-width-btn ${d.lineWidth === w ? 'active' : ''}`}
                                    onClick={() => updateDrawingStyle(d.id, d.lineStyle, w)}
                                  >
                                    <span
                                      className="tv-led-width-line"
                                      style={{ height: `${w}px` }}
                                    />
                                    {w}px
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {d.type === 'fibo' && d.fiboLevels && (
                            <div className="tv-led-fibo-levels">
                              <span className="tv-led-label">Các mức Fibonacci Retracement:</span>
                              <div className="tv-led-fibo-grid">
                                {d.fiboLevels.map((lvl) => (
                                  <div key={lvl.label} className="tv-led-fibo-row">
                                    <span className="tv-led-fibo-tag" style={{ color: lvl.color }}>
                                      {lvl.label}
                                    </span>
                                    <span className="tv-led-fibo-val">{fmt(lvl.price)} đ</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Drawer Footer */}
            <div className="tv-lid-footer">
              <span className="tv-lid-foot-hint">
                💡 <strong>Mẹo:</strong> Click vào đường bất kỳ để <strong>Highlight</strong>, bấm <code>✕</code> hoặc nhấn phím <code>Delete</code> để xóa nhanh!
              </span>
            </div>
          </aside>
        )}
      </div>

      {/* 6. BOTTOM TIMEFRAME BAR */}
      <div className="tv-bottom-bar">
        <div className="tv-range-list">
          {RANGES.map((r) => (
            <button
              key={r}
              className={`tv-range-btn ${selectedRange === r ? 'active' : ''}`}
              onClick={() => onRangeChange?.(r)}
            >
              {r.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
