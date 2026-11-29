import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { newsAPI } from '@/infrastructure/repositories/api';
import './NewsWidget.css';

/**
 * [P3-06] NewsWidget — Widget hiển thị tin tức tài chính & chứng khoán mới nhất
 * trên trang Dashboard hoặc Sidebar.
 */
export default function NewsWidget({ limit = 5, ticker = null }) {
  const navigate = useNavigate();
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);

    const req = ticker ? newsAPI.getByTicker(ticker) : newsAPI.getLatest();
    req
      .then((res) => {
        if (cancelled) return;
        const d = res.data;
        const list = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : [];
        setArticles(list.slice(0, limit));
      })
      .catch(() => {
        if (!cancelled) setArticles([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [ticker, limit]);

  return (
    <div className="news-widget-card">
      <div className="news-widget-header">
        <div>
          <span className="news-widget-kicker">TIN TỨC THỊ TRƯỜNG 24/7</span>
          <h2 className="news-widget-title">
            {ticker ? `Tin Tức Liên Quan ${ticker}` : 'Tiêu Điểm Tài Chính Mới Nhất'}
          </h2>
        </div>
        <Link to="/news" className="news-widget-more">
          Xem tất cả →
        </Link>
      </div>

      {loading ? (
        <div className="news-widget-empty">Đang tải bản tin tài chính...</div>
      ) : articles.length === 0 ? (
        <div className="news-widget-empty">Chưa có bản tin mới.</div>
      ) : (
        <div className="news-widget-list">
          {articles.map((item, idx) => (
            <a
              key={item.id || item.link || idx}
              href={item.link}
              target="_blank"
              rel="noopener noreferrer"
              className="news-widget-item"
            >
              <div className="news-widget-item-meta">
                <span className="nw-source">{item.source || 'Báo tài chính'}</span>
                <span className="nw-dot">·</span>
                <span className="nw-date">{item.publishedAt || item.pubDate || 'Mới cập nhật'}</span>
                {item.relatedTickers && (
                  <span
                    className="nw-ticker mono-num"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      navigate(`/stocks/${item.relatedTickers.split(',')[0].trim()}`);
                    }}
                  >
                    {item.relatedTickers.split(',')[0].trim()}
                  </span>
                )}
              </div>
              <h4 className="nw-headline">{item.title}</h4>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
