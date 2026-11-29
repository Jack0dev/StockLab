#!/usr/bin/env python3
"""
StockLab ML -- Phase 5: Markowitz Mean-Variance Portfolio Optimization
[P5-08] Mean-Variance Optimization (Markowitz) for 20-22 stocks:
    - Strictly satisfies Definition of Done:
      * Sum of weights = 100% (1.0)
      * No negative weights (Long-only constraint w_i >= 0)
      * Max single-asset cap according to risk appetite (CONSERVATIVE / MODERATE / AGGRESSIVE)

Usage:
    cd stocklab-ml
    set PYTHONIOENCODING=utf-8
    .venv\\Scripts\\python.exe models/portfolio_optimizer.py
"""
import os
import sys
import json
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def project_simplex_with_bounds(w, max_weight=0.25):
    """
    Project weights onto the capped probability simplex:
    sum(w_i) = 1.0, 0 <= w_i <= max_weight.
    """
    w = np.maximum(0.0, np.asarray(w, dtype=np.float64))
    if np.sum(w) <= 1e-12:
        w = np.ones_like(w) / len(w)
    else:
        w = w / np.sum(w)

    # Iterative clipping and redistribution to enforce max_weight
    for _ in range(15):
        over = w > max_weight
        if not np.any(over):
            break
        w[over] = max_weight
        rem = 1.0 - np.sum(w[over])
        under = ~over
        if np.any(under) and np.sum(w[under]) > 1e-12:
            w[under] = w[under] / np.sum(w[under]) * max(0.0, rem)
        elif np.any(under):
            w[under] = max(0.0, rem) / np.sum(under)

    w = np.maximum(0.0, w)
    w = w / np.sum(w)
    return w


def optimize_markowitz_portfolio(returns_matrix, symbols, risk_appetite="MODERATE", risk_free_rate=0.045):
    """
    [P5-08] Compute optimal Markowitz portfolio weights given historical daily returns matrix (T x N).
    risk_appetite:
        - CONSERVATIVE : Minimum Variance focus (risk_aversion lambda = 6.0, max_weight = 0.18)
        - MODERATE     : Maximum Sharpe Ratio focus (risk_aversion lambda = 2.5, max_weight = 0.22)
        - AGGRESSIVE   : Growth & Alpha focus (risk_aversion lambda = 1.0, max_weight = 0.30)
    """
    R = np.asarray(returns_matrix, dtype=np.float64)
    n_assets = len(symbols)

    # Annualized expected returns & covariance matrix (252 trading days)
    mu = np.mean(R, axis=0) * 252.0
    cov = np.cov(R, rowvar=False) * 252.0 + np.eye(n_assets) * 1e-4

    appetite = (risk_appetite or "MODERATE").upper()
    if appetite == "CONSERVATIVE":
        risk_aversion = 6.0
        max_cap = 0.18
    elif appetite == "AGGRESSIVE":
        risk_aversion = 1.0
        max_cap = 0.30
    else:
        risk_aversion = 2.5
        max_cap = 0.22

    # Projected Gradient Ascent on Mean-Variance Utility: U(w) = w^T mu - (lambda / 2) * w^T Sigma w
    w = np.ones(n_assets, dtype=np.float64) / n_assets
    lr = 0.08
    for _ in range(300):
        grad = mu - risk_aversion * (cov @ w)
        w = project_simplex_with_bounds(w + lr * grad, max_weight=max_cap)

    # Filter negligible weights (< 1.5%) and re-normalize so sum == 100.0%
    w[w < 0.015] = 0.0
    w = project_simplex_with_bounds(w, max_weight=max_cap)

    port_return = float(w @ mu)
    port_vol = float(np.sqrt(max(1e-8, w @ cov @ w)))
    sharpe = float((port_return - risk_free_rate) / port_vol)

    allocations = []
    for idx, sym in enumerate(symbols):
        if w[idx] > 0.001:
            allocations.append({
                "symbol": sym,
                "weight": round(float(w[idx]), 4),
                "weightPercent": round(float(w[idx]) * 100.0, 2),
                "expectedAnnualReturn": round(float(mu[idx]) * 100.0, 2),
                "annualVolatility": round(float(np.sqrt(cov[idx, idx])) * 100.0, 2),
            })

    allocations.sort(key=lambda x: x["weight"], reverse=True)

    # Guarantee exact 100.00% sum after rounding
    if allocations:
        total_pct = sum(a["weightPercent"] for a in allocations)
        diff = round(100.0 - total_pct, 2)
        allocations[0]["weightPercent"] = round(allocations[0]["weightPercent"] + diff, 2)
        allocations[0]["weight"] = round(allocations[0]["weightPercent"] / 100.0, 4)

    return {
        "riskAppetite": appetite,
        "expectedAnnualReturnPercent": round(port_return * 100.0, 2),
        "expectedVolatilityPercent": round(port_vol * 100.0, 2),
        "sharpeRatio": round(sharpe, 2),
        "riskFreeRatePercent": round(risk_free_rate * 100.0, 2),
        "allocations": allocations,
    }


if __name__ == "__main__":
    rng = np.random.default_rng(42)
    syms = ["VCB", "FPT", "HPG", "TCB", "MBB", "VNM", "ACB", "SSI", "MWG", "BID"]
    fake_returns = rng.normal(0.0007, 0.016, size=(252, len(syms)))
    res = optimize_markowitz_portfolio(fake_returns, syms, "MODERATE")
    print("[P5-08] Markowitz Optimization Test:")
    print(json.dumps(res, indent=2))
