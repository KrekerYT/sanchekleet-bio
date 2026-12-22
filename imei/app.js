(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.("#08090c");
    tg.setBackgroundColor?.("#08090c");
  }

  const WORKER_API_URL = "https://imeis.easyhubapi.workers.dev";
  const ADMIN_ID = 8768049024;
  const STORAGE_KEY = "seller_imei_shop_state_v3";
  const defaultState = {
    balance: 0,
    ordersCount: 0,
    boughtCount: 0,
    totalSpent: 0,
    purchases: []
  };

  let state = loadState();
  let qty = 1;
  let usdtPrice = 0.9989;
  let lastRateFetch = Date.now();
  let checkoutContext = { mode: "buy", amount: 15, qty: 1, bonus: 0, discountPct: 0, promo: "" };

  const TIERS = [
    { min: 1, max: 19, price: 15, tierIndex: "1", nextMin: 20, nextPrice: 12 },
    { min: 20, max: 49, price: 12, tierIndex: "2", nextMin: 50, nextPrice: 11 },
    { min: 50, max: 99, price: 11, tierIndex: "3", nextMin: 100, nextPrice: 10 },
    { min: 100, max: Infinity, price: 10, tierIndex: "4", nextMin: null, nextPrice: null }
  ];

  const PROMO_CODES = {
    QUSA10: 10,
    IMEI5: 5,
    VIP15: 15
  };

  const PAY_COINS = [
    { sym: "TON", id: "the-open-network", color: "#0098ea", badge: "💎", price: 0.718, usdDec: 3, amtDec: 4 },
    { sym: "USDT", id: "tether", color: "#26a17b", badge: "₮", price: 0.9989, usdDec: 4, amtDec: 2 },
    { sym: "BTC", id: "bitcoin", color: "#f7931a", badge: "₿", price: 45275.10, usdDec: 2, amtDec: 8 },
    { sym: "ETH", id: "ethereum", color: "#627eea", badge: "♦", price: 1476.47, usdDec: 2, amtDec: 6 },
    { sym: "USDC", id: "usd-coin", color: "#2775ca", badge: "$", price: 0.9997, usdDec: 4, amtDec: 2 },
    { sym: "LTC", id: "litecoin", color: "#9ca3af", badge: "Ł", price: 41.62, usdDec: 2, amtDec: 5 },
    { sym: "TRX", id: "tron", color: "#ef0027", badge: "▼", price: 0.2788, usdDec: 4, amtDec: 2 },
    { sym: "BNB", id: "binancecoin", color: "#f3ba2f", badge: "❖", price: 443.35, usdDec: 2, amtDec: 5 },
    { sym: "XMR", id: "monero", color: "#ff6600", badge: "M", price: 369.00, usdDec: 2, amtDec: 5 }
  ];

  const TICKER_COINS = [
    { sym: "ETH", id: "ethereum", color: "#627eea", chg: -0.21, price: 1470.49, decimals: 2 },
    { sym: "TON", id: "the-open-network", color: "#0098ea", chg: -0.42, price: 0.718, decimals: 3 },
    { sym: "USDT", id: "tether", color: "#26a17b", chg: -0.02, price: 0.9988, decimals: 4 },
    { sym: "USDC", id: "usd-coin", color: "#2775ca", chg: 0.01, price: 0.9997, decimals: 4 }
  ];

  // DOM
  const elUserName = document.getElementById("userName");
  const elUserAvatar = document.getElementById("userAvatar");
  const elClock = document.getElementById("liveClock");
  const elBalance = document.getElementById("balanceValue");
  const elStatOrders = document.getElementById("statOrders");
  const elStatBought = document.getElementById("statBought");
  const elRatesList = document.getElementById("ratesList");
  const elRateAge = document.getElementById("rateAge");
  const elQtyInput = document.getElementById("qtyInput");
  const elTotalUsd = document.getElementById("totalUsd");
  const elTierHint = document.getElementById("tierHint");
  const elTotalUsdt = document.getElementById("totalUsdt");
  const elPurchasesEmpty = document.getElementById("purchasesEmpty");
  const elPurchasesList = document.getElementById("purchasesList");
  const elRefSpent = document.getElementById("refSpent");

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? { ...defaultState, ...JSON.parse(raw) } : { ...defaultState };
    } catch {
      return { ...defaultState };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));
  }

  function initUser() {
    const user = tg?.initDataUnsafe?.user;
    if (user) {
      const display = user.username ? `@${user.username}` : (user.first_name || "Telegram");
      elUserName.textContent = display;
      if (user.photo_url && user.photo_url.startsWith("https://")) {
        elUserAvatar.innerHTML = `<img src="${escapeHtml(user.photo_url)}" alt="" class="avatar-img" />`;
      } else {
        const initials = (user.first_name || user.username || "TG").slice(0, 2).toUpperCase();
        elUserAvatar.textContent = initials;
      }
    }
    const params = new URLSearchParams(window.location.search);
    if (params.has("bal")) state.balance = Number(params.get("bal")) || 0;
    if (params.has("orders")) state.ordersCount = Number(params.get("orders")) || 0;
    if (params.has("bought")) state.boughtCount = Number(params.get("bought")) || 0;
  }

  function updateClock() {
    const now = new Date();
    elClock.textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    elRateAge.textContent = `${Math.max(0, Math.floor((Date.now() - lastRateFetch) / 1000))}с`;
  }

  function renderTicker() {
    elRatesList.innerHTML = TICKER_COINS.map((r) => {
      const isNeg = r.chg < 0;
      const formatted = r.price >= 100
        ? r.price.toLocaleString("en-US", { minimumFractionDigits: r.decimals, maximumFractionDigits: r.decimals })
        : r.price.toFixed(r.decimals);
      return `
        <div class="rate-chip">
          <div class="rate-top">
            <span class="coin-badge" style="background:${r.color}">${r.sym[0]}</span>
            <span class="coin-sym">${r.sym}</span>
            <span class="coin-chg ${isNeg ? "neg" : "pos"}">${isNeg ? "" : "+"}${r.chg.toFixed(2)}%</span>
          </div>
          <div class="rate-price">$${formatted}</div>
        </div>
      `;
    }).join("");
  }

  async function fetchLiveRates() {
    try {
      const ids = PAY_COINS.map((c) => c.id).join(",");
      const url = `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("rate fetch failed");
      const data = await res.json();

      PAY_COINS.forEach((c) => {
        if (data[c.id]?.usd) c.price = data[c.id].usd;
      });
      TICKER_COINS.forEach((t) => {
        if (data[t.id]?.usd) t.price = data[t.id].usd;
        if (typeof data[t.id]?.usd_24h_change === "number") t.chg = data[t.id].usd_24h_change;
      });
      usdtPrice = PAY_COINS.find((c) => c.sym === "USDT")?.price || 0.9989;
    } catch {
      // keep fallback rates
    } finally {
      lastRateFetch = Date.now();
      renderTicker();
      updateCalculator();
      renderCheckout();
    }
  }

  function getTier(count) {
    return TIERS.find((t) => count >= t.min && count <= t.max) || TIERS[0];
  }

  function updateCalculator() {
    qty = Math.max(1, Math.min(9999, parseInt(elQtyInput.value, 10) || 1));
    elQtyInput.value = qty;

    const tier = getTier(qty);
    const total = qty * tier.price;
    const usdt = total / usdtPrice;
    const bonus = Math.floor(qty / 10);

    elTotalUsd.textContent = `${total}$`;
    elTotalUsdt.textContent = `≈ ${usdt.toFixed(2)} USDT`;

    if (tier.nextMin) {
      const diff = tier.nextMin - qty;
      elTierHint.textContent = `${tier.price}$/шт · ещё ${diff} шт до ${tier.nextPrice}$/шт` + (bonus > 0 ? ` · +${bonus} в подарок` : "");
    } else {
      elTierHint.textContent = `${tier.price}$/шт · максимальная скидка 33%` + (bonus > 0 ? ` · +${bonus} в подарок` : "");
    }

    document.querySelectorAll(".price-row").forEach((row) => {
      row.classList.toggle("active-tier", row.dataset.tier === tier.tierIndex);
    });
  }

  function switchTab(tabName) {
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    document.getElementById(`tab-${tabName}`).classList.add("active");
    document.querySelectorAll(".nav-item").forEach((n) => {
      n.classList.toggle("active", n.dataset.tab === tabName);
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCheckout() {
    const finalAmount = Math.max(1, +(checkoutContext.amount * (1 - checkoutContext.discountPct / 100)).toFixed(2));
    document.getElementById("checkoutAmount").textContent = `${Number.isInteger(finalAmount) ? finalAmount : finalAmount}$`;

    const labelEl = document.getElementById("checkoutItemLabel");
    const upsellEl = document.getElementById("checkoutUpsellPill");
    const balBtn = document.getElementById("btnPayWithBalance");

    if (checkoutContext.mode === "topup") {
      labelEl.textContent = "Пополнение баланса";
      upsellEl.classList.add("hidden");
      balBtn.classList.add("hidden");
    } else {
      labelEl.textContent = `${checkoutContext.qty} IMEI` + (checkoutContext.bonus ? ` (+${checkoutContext.bonus} подарок)` : "");
      const tier = getTier(checkoutContext.qty);
      if (tier.nextMin) {
        const diff = tier.nextMin - checkoutContext.qty;
        const pct = Math.round((1 - tier.nextPrice / 15) * 100);
        upsellEl.textContent = `Добавьте ещё ${diff} шт → ${tier.nextPrice}$/шт (-${pct}%)`;
        upsellEl.classList.remove("hidden");
      } else {
        upsellEl.classList.add("hidden");
      }
      balBtn.classList.remove("hidden");
      document.getElementById("payBalanceSub").textContent = `на балансе ${state.balance}$ · мгновенно`;
    }

    const grid = document.getElementById("cryptoPayGrid");
    grid.innerHTML = PAY_COINS.map((c) => {
      const usdFormatted = c.price >= 100
        ? c.price.toLocaleString("en-US", { minimumFractionDigits: c.usdDec, maximumFractionDigits: c.usdDec })
        : c.price.toFixed(c.usdDec);
      const coinAmount = (finalAmount / c.price).toFixed(c.amtDec);
      return `
        <button class="crypto-tile" data-asset="${c.sym}">
          <div class="crypto-icon-circle" style="background:${c.color}">${c.badge}</div>
          <div class="crypto-sym">${c.sym}</div>
          <div class="crypto-usd">$${usdFormatted}</div>
          <div class="crypto-equiv">≈ ${coinAmount}</div>
        </button>
      `;
    }).join("");

    grid.querySelectorAll(".crypto-tile").forEach((tile) => {
      tile.addEventListener("click", () => handleCryptoSelect(tile.dataset.asset, finalAmount));
    });
  }

  async function handleCryptoSelect(asset, usdAmount) {
    const userId = tg?.initDataUnsafe?.user?.id || 0;
    showToast(`Создаём счёт ${asset}...`);

    try {
      const res = await fetch(`${WORKER_API_URL}/api/create-invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          mode: checkoutContext.mode,
          asset,
          amount: usdAmount,
          qty: checkoutContext.qty,
          promo: checkoutContext.promo || ""
        })
      });
      const data = await res.json();
      if (!data.ok || !data.pay_url) {
        throw new Error(data.error || "Ошибка создания счёта");
      }

      openModal(
        `Оплата ${data.amount}$ (${asset})`,
        `
          <p>Счёт <strong>#${data.invoice_id}</strong> создан.</p>
          <button class="modal-btn" id="btnOpenCryptoBot">💳 Перейти в CryptoBot</button>
          <button class="modal-btn" id="btnCheckCryptoPay" style="background:#1c1e26;color:#fff;border:1px solid rgba(255,255,255,0.14);">🔄 Проверить оплату</button>
        `,
        () => {
          document.getElementById("btnOpenCryptoBot").addEventListener("click", () => {
            if (tg?.openTelegramLink) {
              tg.openTelegramLink(data.pay_url);
            } else {
              window.open(data.pay_url, "_blank");
            }
          });

          document.getElementById("btnCheckCryptoPay").addEventListener("click", async () => {
            showToast("Проверяем оплату...");
            const chk = await fetch(`${WORKER_API_URL}/api/check-invoice`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ invoice_id: data.invoice_id, userId })
            });
            const chkData = await chk.json();
            if (!chkData.paid) {
              showToast("Оплата ещё не поступила");
              return;
            }
            if (!chkData.already_processed) {
              if (chkData.mode === "topup") {
                state.balance = Number((state.balance + chkData.amount).toFixed(2));
                showToast(`Баланс пополнен на ${chkData.amount}$!`);
              } else {
                const count = (chkData.qty || 0) + (chkData.bonus || 0);
                state.ordersCount += 1;
                state.boughtCount += count;
                state.totalSpent = Number((state.totalSpent + chkData.amount).toFixed(2));
                state.purchases.unshift({
                  id: data.invoice_id,
                  qty: chkData.qty,
                  bonus: chkData.bonus,
                  unitPrice: getTier(chkData.qty).price,
                  total: chkData.amount,
                  date: new Date().toLocaleString("ru-RU"),
                  imeis: chkData.imeis || []
                });
                switchTab("purchases");
                showToast(`Оплачено! Выдано ${count} IMEI`);
              }
              saveState();
              renderProfileAndPurchases();
            }
            closeModal();
          });
        }
      );

      if (tg?.openTelegramLink) {
        tg.openTelegramLink(data.pay_url);
      } else {
        window.open(data.pay_url, "_blank");
      }
    } catch (err) {
      showToast(err.message || "Ошибка подключения к боту");
    }
  }

  function renderProfileAndPurchases() {
    elBalance.textContent = `${state.balance}$`;
    elStatOrders.textContent = state.ordersCount;
    elStatBought.textContent = state.boughtCount;
    elRefSpent.textContent = `${state.totalSpent}$`;

    if (!state.purchases.length) {
      elPurchasesEmpty.classList.remove("hidden");
      elPurchasesList.classList.add("hidden");
      return;
    }

    elPurchasesEmpty.classList.add("hidden");
    elPurchasesList.classList.remove("hidden");
    elPurchasesList.innerHTML = state.purchases.map((p) => `
      <div class="purchase-item">
        <div class="purchase-head">
          <span>Заказ #${p.id} · ${p.qty} IMEI${p.bonus ? ` (+${p.bonus} бонус)` : ""}</span>
          <span>${p.total}$</span>
        </div>
        <div class="purchase-meta">${p.date} · ${p.unitPrice}$/шт</div>
        <div class="imei-box">${p.imeis.join("\n")}</div>
      </div>
    `).join("");
  }

  function generateImeiLuhn() {
    const digits = "35" + Array.from({ length: 12 }, () => Math.floor(Math.random() * 10)).join("");
    let sum = 0;
    for (let i = 0; i < 14; i++) {
      let d = parseInt(digits[i], 10);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    return digits + ((10 - (sum % 10)) % 10);
  }

  function showToast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add("hidden"), 2400);
  }

  function openModal(title, html, onMount) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = html;
    document.getElementById("modalBackdrop").classList.remove("hidden");
    if (onMount) onMount();
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.add("hidden");
  }

  // Listeners
  document.getElementById("modalClose").addEventListener("click", closeModal);
  document.getElementById("modalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  });

  document.getElementById("btnQtyMinus").addEventListener("click", () => {
    elQtyInput.value = Math.max(1, qty - 1);
    updateCalculator();
  });

  document.getElementById("btnQtyPlus").addEventListener("click", () => {
    elQtyInput.value = Math.min(9999, qty + 1);
    updateCalculator();
  });

  elQtyInput.addEventListener("input", updateCalculator);

  document.querySelectorAll(".pack-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      elQtyInput.value = btn.dataset.qty;
      updateCalculator();
      showToast(`Выбран пак: ${btn.dataset.qty} IMEI`);
    });
  });

  document.getElementById("btnTopUp").addEventListener("click", () => {
    openModal(
      "Пополнение баланса",
      `
        <p>Укажите сумму пополнения в USD ($):</p>
        <input type="number" id="topUpAmount" class="modal-input" value="50" min="1" />
        <button class="modal-btn" id="confirmTopUp">Перейти к оплате криптой</button>
      `,
      () => {
        document.getElementById("confirmTopUp").addEventListener("click", () => {
          const amount = Math.max(1, Number(document.getElementById("topUpAmount").value) || 50);
          closeModal();
          checkoutContext = { mode: "topup", amount, qty: 0, bonus: 0, discountPct: 0 };
          renderCheckout();
          switchTab("checkout");
        });
      }
    );
  });

  document.getElementById("btnBuy").addEventListener("click", () => {
    const tier = getTier(qty);
    const total = qty * tier.price;
    const bonus = Math.floor(qty / 10);
    checkoutContext = { mode: "buy", amount: total, qty, bonus, discountPct: 0 };
    renderCheckout();
    switchTab("checkout");
  });

  document.getElementById("btnBackToShop").addEventListener("click", () => switchTab("shop"));

  document.getElementById("btnCopyAmount").addEventListener("click", () => {
    const txt = document.getElementById("checkoutAmount").textContent.replace("$", "");
    navigator.clipboard?.writeText(txt);
    showToast(`Сумма ${txt}$ скопирована`);
  });

  document.getElementById("btnApplyPromo").addEventListener("click", () => {
    const code = document.getElementById("promoInput").value.trim().toUpperCase();
    if (PROMO_CODES[code]) {
      checkoutContext.discountPct = PROMO_CODES[code];
      checkoutContext.promo = code;
      renderCheckout();
      showToast(`Промокод ${code}: скидка ${PROMO_CODES[code]}%`);
    } else {
      showToast("Промокод не найден");
    }
  });

  document.getElementById("btnPayWithBalance").addEventListener("click", () => {
    const finalAmount = Math.max(1, +(checkoutContext.amount * (1 - checkoutContext.discountPct / 100)).toFixed(2));
    if (state.balance < finalAmount) {
      showToast(`Недостаточно средств (нужно ${finalAmount}$)`);
      return;
    }
    const totalCount = checkoutContext.qty + checkoutContext.bonus;
    const imeis = Array.from({ length: totalCount }, () => generateImeiLuhn());
    state.balance = +(state.balance - finalAmount).toFixed(2);
    state.ordersCount += 1;
    state.boughtCount += totalCount;
    state.totalSpent += finalAmount;
    state.purchases.unshift({
      id: Math.floor(100000 + Math.random() * 900000),
      qty: checkoutContext.qty,
      bonus: checkoutContext.bonus,
      unitPrice: getTier(checkoutContext.qty).price,
      total: finalAmount,
      date: new Date().toLocaleString("ru-RU"),
      imeis
    });
    saveState();
    renderProfileAndPurchases();
    if (tg?.sendData) {
      tg.sendData(JSON.stringify({ action: "buy_balance", qty: checkoutContext.qty, promo: checkoutContext.promo || "" }));
    }
    switchTab("purchases");
    showToast(`Оплачено! Выдано ${totalCount} IMEI`);
  });

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.addEventListener("click", () => switchTab(item.dataset.tab));
  });

  document.getElementById("btnReferral").addEventListener("click", () => {
    const unlocked = state.totalSpent >= 500;
    openModal(
      "Реферальная система",
      unlocked
        ? `<p>Доступ открыт! Ваша ссылка:</p><div class="imei-box">https://t.me/selIerimeibot?start=ref_${elUserName.textContent.replace("@", "")}</div>`
        : `<p>Реферальная программа открывается после покупок на сумму от <strong>500$</strong>.</p><p>Текущий прогресс: <strong>${state.totalSpent}$ / 500$</strong></p>`
    );
  });

  document.getElementById("btnFaq").addEventListener("click", () => {
    openModal(
      "FAQ — Частые вопросы",
      `<p><strong>Как происходит оплата?</strong><br/>Через CryptoBot (TON, USDT, BTC, ETH, USDC, LTC, TRX, BNB, XMR) или внутренний баланс.</p>
       <p><strong>Есть ли оптовые скидки?</strong><br/>От 20 шт — 12$, от 50 шт — 11$, от 100 шт — 10$/шт. Плюс +1 IMEI за каждые 10 шт.</p>`
    );
  });

  document.getElementById("btnReviews").addEventListener("click", () => {
    openModal(
      "Reviews — Отзывы",
      `<p>Канал с отзывами клиентов: <strong>@SHOPIMEI_REPUTATION</strong></p>
       <p>Средняя оценка: ★★★★★ (5.0 / 5.0)</p>
       <button class="modal-btn" id="openReviewsChannel">Открыть отзывы</button>`,
      () => {
        document.getElementById("openReviewsChannel").addEventListener("click", () => {
          if (tg?.openTelegramLink) {
            tg.openTelegramLink("https://t.me/SHOPIMEI_REPUTATION");
          } else {
            window.open("https://t.me/SHOPIMEI_REPUTATION", "_blank");
          }
        });
      }
    );
  });

  document.getElementById("btnSupport").addEventListener("click", () => {
    openModal(
      "Support — Поддержка",
      `<p>График работы: <strong>9:00–22:00 МСК</strong></p>
       <p>Оператор: <strong>@renat785</strong></p>
       <button class="modal-btn" id="openSupportChat">Написать в поддержку</button>`,
      () => {
        document.getElementById("openSupportChat").addEventListener("click", () => {
          if (tg?.openTelegramLink) {
            tg.openTelegramLink("https://t.me/renat785");
          } else {
            window.open("https://t.me/renat785", "_blank");
          }
        });
      }
    );
  });

  async function syncUserFromServer() {
    const userId = tg?.initDataUnsafe?.user?.id;
    if (!userId) return;
    if (Number(userId) === ADMIN_ID) {
      document.getElementById("btnAdminOpen")?.classList.remove("hidden");
    }
    try {
      const res = await fetch(`${WORKER_API_URL}/api/user`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId })
      });
      const data = await res.json();
      if (data.ok && data.user) {
        state.balance = data.user.balance ?? state.balance;
        state.ordersCount = data.user.orders ?? state.ordersCount;
        state.boughtCount = data.user.bought ?? state.boughtCount;
        state.totalSpent = data.user.spent ?? state.totalSpent;
        saveState();
        renderProfileAndPurchases();
      }
      if (data.isAdmin) {
        document.getElementById("btnAdminOpen")?.classList.remove("hidden");
      }
    } catch {
      // ignore offline sync error
    }
  }

  document.getElementById("btnAdminOpen")?.addEventListener("click", async () => {
    const adminId = tg?.initDataUnsafe?.user?.id || ADMIN_ID;
    let statsText = "Загрузка...";
    try {
      const st = await fetch(`${WORKER_API_URL}/api/admin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminId, action: "stats" })
      });
      const stData = await st.json();
      if (stData.ok) {
        statsText = `Юзеров: <strong>${stData.totalUsers}</strong><br/>Последние ID: <code>${stData.recentIds.join(", ") || "—"}</code>`;
      }
    } catch {
      statsText = "Не удалось загрузить статистику";
    }

    openModal(
      "⚙️ Админ-панель (@renat785)",
      `
        <div style="font-size:12px;color:#94a3b8;">${statsText}</div>
        <input type="number" id="admTargetId" class="modal-input" placeholder="Telegram ID юзера" value="${adminId}" />
        <input type="number" id="admAmount" class="modal-input" placeholder="Сумма ($)" value="100" />
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="modal-btn" id="admSetBal">Задать баланс</button>
          <button class="modal-btn" id="admAddBal" style="background:#22c55e;color:#052e16;">+ Добавить</button>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="modal-btn" id="admSubBal" style="background:#ef4444;color:#fff;">- Списать</button>
          <button class="modal-btn" id="admCheckUser" style="background:#1c1e26;color:#fff;border:1px solid rgba(255,255,255,0.14);">Инфо юзера</button>
        </div>
        <div id="admResult" style="font-size:12.5px;color:#cbd5e1;"></div>
      `,
      () => {
        const callAdm = async (action, sign = 1) => {
          const targetId = Number(document.getElementById("admTargetId").value);
          const amount = Number(document.getElementById("admAmount").value) * sign;
          const res = await fetch(`${WORKER_API_URL}/api/admin`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ adminId, action, targetId, amount })
          });
          const data = await res.json();
          const out = document.getElementById("admResult");
          if (!data.ok) {
            out.textContent = `Ошибка: ${data.error}`;
            return;
          }
          out.innerHTML = `ID <b>${data.targetId}</b>: баланс <b>${data.user.balance}$</b>, заказов <b>${data.user.orders}</b>, куплено <b>${data.user.bought}</b>`;
          if (targetId === Number(adminId)) {
            state.balance = data.user.balance;
            saveState();
            renderProfileAndPurchases();
          }
        };

        document.getElementById("admSetBal").addEventListener("click", () => callAdm("set"));
        document.getElementById("admAddBal").addEventListener("click", () => callAdm("add", 1));
        document.getElementById("admSubBal").addEventListener("click", () => callAdm("add", -1));
        document.getElementById("admCheckUser").addEventListener("click", () => callAdm("get"));
      }
    );
  });

  // Init
  initUser();
  syncUserFromServer();
  renderTicker();
  updateCalculator();
  renderProfileAndPurchases();
  updateClock();
  fetchLiveRates();
  setInterval(updateClock, 1000);
  setInterval(fetchLiveRates, 30000);
})();
