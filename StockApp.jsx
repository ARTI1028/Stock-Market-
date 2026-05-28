import React, { useEffect, useMemo, useState } from "react";
import "./StockApp.css";
import logo from "./stock.png";
import TradingViewWidget from "./TradingViewWidget";

const FINNHUB_KEY = "d8buj0hr01qkc5gdhaq0d8buj0hr01qkc5gdhaqg";
const QUOTE_URL = (symbol) =>
  `https://finnhub.io/api/v1/quote?symbol=${symbol}&token=${FINNHUB_KEY}`;
const CANDLE_URL = (symbol, from, to) =>
  `https://finnhub.io/api/v1/stock/candle?symbol=${symbol}&resolution=15&from=${from}&to=${to}&token=${FINNHUB_KEY}`;

function formatTime(value) {
  if (value == null) return "";
  const time = Number(value);
  const ms = time < 1e12 ? time * 1000 : time;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatPrice(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 2,
  });
}

 const TICKER_CORRECTIONS = {
   APPL: "AAPL",
 };

 function normalizeSymbol(sym) {
  if (!sym) return sym;
  const up = String(sym).trim().toUpperCase();
 return TICKER_CORRECTIONS[up] || up;
 }

function generateFallbackChartData(stock, points = 24) {
  const now = Date.now();
  const interval = 15 * 60 * 1000;
  const startPrice = stock.open && Number.isFinite(stock.open) ? stock.open : stock.price;
  const endPrice = stock.price;
  const range = stock.high && stock.low ? stock.high - stock.low : Math.max(endPrice - startPrice, 1);
  const amplitude = Math.abs(range) * 0.15;

  return Array.from({ length: points }, (_, index) => {
    const progress = index / (points - 1);
    const close = Number((startPrice + (endPrice - startPrice) * progress + Math.sin(progress * Math.PI * 2) * amplitude).toFixed(2));
    const open = Number((startPrice + (endPrice - startPrice) * Math.max(progress - 0.05, 0) + Math.cos(progress * Math.PI * 2) * amplitude * 0.4).toFixed(2));
    const high = Math.max(open, close) + Number((Math.random() * amplitude * 0.3).toFixed(2));
    const low = Math.min(open, close) - Number((Math.random() * amplitude * 0.3).toFixed(2));

    return {
      time: now - (points - 1 - index) * interval,
      open,
      high,
      low,
      close,
    };
  });
}

function StockApp() {
  const [search, setSearch] = useState("MSFT");
  const [symbol, setSymbol] = useState("MSFT");
  const [stock, setStock] = useState(null);
  const [chartData, setChartData] = useState([]);
  const [chartMode, setChartMode] = useState("15min");
  const [isFallbackChart, setIsFallbackChart] = useState(false);
  const [quoteRaw, setQuoteRaw] = useState(null);
  const [showRaw, setShowRaw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const positive = stock ? Number(stock.change) >= 0 : true;

  const chartPoints = useMemo(() => {
    if (!Array.isArray(chartData)) return [];
    return chartData
      .filter(
        (item) =>
          item &&
          Number.isFinite(item.open) &&
          Number.isFinite(item.close) &&
          Number.isFinite(item.high) &&
          Number.isFinite(item.low)
      )
      .map((item) => ({
        ...item,
        label: formatTime(item.time),
        isBull: item.close >= item.open,
      }));
  }, [chartData]);

  useEffect(() => {
    fetchSymbolData(symbol);
  }, [symbol]);

  useEffect(() => {
    let mounted = true;
    async function pollQuote() {
      if (!symbol) return;
      try {
        const res = await fetch(QUOTE_URL(symbol));
        const json = await res.json();
        if (!res.ok || !json || json.c == null) return;

          setQuoteRaw(json);

        const price = Number(json.c);
        const open = Number(json.o);
        const high = Number(json.h);
        const low = Number(json.l);
        const change = json.d;
        const percent = json.dp != null ? `${json.dp}%` : "-";

        if (!mounted) return;
        setStock((prev) => ({
          ...(prev || {}),
          symbol: symbol.toUpperCase(),
          price,
          open,
          high,
          low,
          change,
          percent,
        }));

        setChartData((prev) => {
          if (!Array.isArray(prev) || prev.length === 0) return prev;
          const last = prev[prev.length - 1];
          const updatedLast = {
            ...(last || {}),
            close: price,
            high: Math.max(last.high || price, price),
            low: Math.min(last.low || price, price),
          };
          const next = prev.slice();
          next[next.length - 1] = updatedLast;
          return next;
        });
      } catch (err) {
      }
    }

    pollQuote();
    const id = setInterval(pollQuote, 15000);
    return () => {
      mounted = false;
      clearInterval(id);
    };
  }, [symbol]);

  async function fetchSymbolData(ticker) {
    if (!ticker) return;

    setLoading(true);
    setError("");
    setIsFallbackChart(false);

    try {
      const currentTime = Math.floor(Date.now() / 1000);
      const oneDayAgo = currentTime - 60 * 60 * 24;

      const quoteResponse = await fetch(QUOTE_URL(ticker));
      const quoteJson = await quoteResponse.json();

      if (!quoteResponse.ok || !quoteJson || quoteJson.c == null) {
        throw new Error(quoteJson.error || quoteJson?.message || "Quote data unavailable.");
      }

      const stockData = {
        symbol: ticker.toUpperCase(),
        price: quoteJson.c,
        open: quoteJson.o,
        high: quoteJson.h,
        low: quoteJson.l,
        previousClose: quoteJson.pc,
        change: quoteJson.d,
        percent: quoteJson.dp != null ? `${quoteJson.dp}%` : "-",
        source: "Finnhub",
      };

      setStock(stockData);
      setQuoteRaw(quoteJson);

      try {
        const candleResponse = await fetch(CANDLE_URL(ticker, oneDayAgo, currentTime));
        const candleJson = await candleResponse.json();

        if (candleResponse.status === 403) {
          throw new Error("Finnhub candle access denied (403)");
        }

        if (
          candleResponse.ok &&
          candleJson &&
          candleJson.s === "ok" &&
          Array.isArray(candleJson.t) &&
          Array.isArray(candleJson.o) &&
          Array.isArray(candleJson.h) &&
          Array.isArray(candleJson.l) &&
          Array.isArray(candleJson.c)
        ) {
          const points = candleJson.t
            .map((timestamp, index) => ({
              time: timestamp,
              open: Number(candleJson.o[index]),
              high: Number(candleJson.h[index]),
              low: Number(candleJson.l[index]),
              close: Number(candleJson.c[index]),
            }))
            .filter(
              (point) =>
                Number.isFinite(point.open) &&
                Number.isFinite(point.high) &&
                Number.isFinite(point.low) &&
                Number.isFinite(point.close)
            );

          setChartMode("15min");
          setChartData(points);
          return;
        }

        throw new Error(candleJson.error || candleJson?.message || candleJson?.s || "Chart data unavailable.");
      } catch (candleError) {
        // If Finnhub denies candle access, show a clearer message and fallback
        const msg = /403/.test(String(candleError.message))
          ? "Finnhub candle access denied (403). Using estimated trend."
          : "Could not load live candle data; showing estimated trend.";
        setError(msg);
        setIsFallbackChart(true);
        setChartMode("estimated");
        setChartData(generateFallbackChartData(stockData));
      }
    } catch (fetchError) {
      const message = fetchError.message || "Failed to load stock data.";
      setError(message);
      setStock(null);
      setChartData([]);
    } finally {
      setLoading(false);
    }
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    const nextSymbol = normalizeSymbol(search);
    if (nextSymbol) {
      setSymbol(nextSymbol);
    }
  }

  return (
    <main className="main">
      <header className="app-header">
      <div className="brand">
      <img src={logo} alt="Stock Market" className="brand-logo" />
     <div>
      <div className="brand-name">Stock Market</div>
      <div className="brand-tag">Live trend dashboard</div>
      </div>
        </div>

    <form className="search-box" onSubmit={handleSearchSubmit}>
       <input
         value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Enter ticker symbol, e.g. AAPL"
            aria-label="Search stock symbol"
          />
    <button type="submit">Search</button>
     </form>
      
      </header>

      <section className="summary-card">
        <div className="summary-top">
        <div>
         <div className="summary-title">{stock?.symbol || symbol} overview</div>
        <div className="stock-price">{stock ? formatPrice(stock.price) : "--"}</div>
         </div>
          <div className={`badge ${positive ? "positive" : "negative"}`}>
            {stock ? `${positive ? "+" : ""}${formatPrice(stock.change)} (${stock.percent})` : "Waiting for data"}
        </div>
      </div>

        <div className="stats-grid">
      <div className="stat-card">
      <span>Open</span>
            <strong>{stock ? formatPrice(stock.open) : "—"}</strong>
       
       </div>
        <div className="stat-card">
      <span>High</span>
      <strong>{stock ? formatPrice(stock.high) : "—"}</strong>
       </div>
      <div className="stat-card">
       <span>Low</span>
       <strong>{stock ? formatPrice(stock.low) : "—"}</strong>
     </div>
      <div className="stat-card">
     <span>Previous close</span>
     <strong>{stock ? formatPrice(stock.previousClose) : "—"}</strong>
       </div>
      <div className="stat-card">
        <span>Source</span>
        <strong>{stock?.source || "Finnhub"}</strong>
      </div>
       <div className="stat-card">
         <span>Status</span>
        <strong>{loading ? "Loading..." : stock ? "Live" : "No data"}</strong>
        </div>
      </div>
      </section>

   <section className="chart-container">
    <div className="chart-card-header">
    <strong>{stock?.symbol || symbol} - TradingView Chart</strong>
    <span>Live market data</span>
    </div>
    {stock ? (
   <TradingViewWidget symbol={stock.symbol || symbol} />
     ) : (
    <div className="empty-state">Loading chart...</div>
  )}
  </section>
  </main>
  );
}

export default StockApp;
