// Browser storage contains only catalogue references and quantities, never customer or payment details.
window.Bag = (() => {
  const key = "rang-bag-v1";
  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value)
        ? value.filter(
            (i) =>
              i &&
              typeof i.id === "string" &&
              Number.isInteger(i.variant) &&
              Number.isInteger(i.qty) &&
              i.qty > 0 &&
              i.qty <= 99,
          )
        : [];
    } catch {
      return [];
    }
  }
  function write(items) {
    localStorage.setItem(key, JSON.stringify(items));
    badge();
  }
  function badge() {
    const el = document.querySelector("#bag-count");
    if (el) el.textContent = read().reduce((s, i) => s + i.qty, 0);
  }
  function same(a, b) {
    return a.id === b.id && a.variant === b.variant && a.sku === b.sku;
  }
  function add(item) {
    const list = read(),
      line = list.find((i) => same(i, item));
    if (line) {
      if (line.qty === 99) throw Error("Maximum 99 per item.");
      line.qty++;
    } else {
      if (list.length >= 50)
        throw Error("Maximum 50 different pieces per order.");
      list.push({ ...item, qty: 1 });
    }
    write(list);
  }
  window.addEventListener("storage", badge);
  badge();
  // A missing/static /api/shop or an unavailable backend must never enable payment links.
  function canCheckout(settings) {
    return ["stripe", "paypal", "demo"].some(k => settings?.providers?.[k] === true);
  }
  return { read, write, same, add, canCheckout };
})();
