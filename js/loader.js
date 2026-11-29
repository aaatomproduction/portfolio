"use strict";
/* Picks the language, loads content/<locale>.html and injects it into index.html. */

(async () => {
  const FALLBACK = "en-US";
  const browserLanguage = (navigator.languages && navigator.languages[0]) || navigator.language || "";
  const preferred = /^hu\b/i.test(browserLanguage) ? "hu-HU" : FALLBACK;
  document.documentElement.lang = preferred;

  async function load(locale) {
    const response = await fetch(`content/${locale}.html`);
    if (!response.ok) throw new Error(`content/${locale}.html: HTTP ${response.status}`);
    return { locale, page: new DOMParser().parseFromString(await response.text(), "text/html") };
  }

  function inject(page) {
    const texts = page.getElementById("ui-text").content;

    /* <head>: title and meta tags */
    document.title = page.title;
    page.head.querySelectorAll("meta[name], meta[property]").forEach((meta) => {
      const key = meta.hasAttribute("name") ? "name" : "property";
      const current = document.head.querySelector(`meta[${key}="${meta.getAttribute(key)}"]`);
      if (current) current.content = meta.content;
      else document.head.append(document.importNode(meta));
    });

    /* Main heading */
    document.getElementById("page-title").textContent = page.querySelector("h1").textContent;

    /* Posts: the common card shell from index.html + media and text from the content file */
    const shell = document.getElementById("card-template").content.firstElementChild;
    const cardList = [...page.querySelectorAll("article")].map((post) => {
      const card = shell.cloneNode(true);
      [...post.attributes].forEach((a) => {
        if (a.name === "id" || a.name.startsWith("data-")) card.setAttribute(a.name, a.value);
      });
      for (const part of [".media", ".meta"]) {
        card.querySelector(part).replaceWith(document.importNode(post.querySelector(part), true));
      }
      return card;
    });
    const feedEl = document.getElementById("feed");
    feedEl.replaceChildren(...cardList);
    feedEl.removeAttribute("aria-busy");

    /* Button labels in the common parts */
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = texts.querySelector(`[data-key="${el.dataset.i18n}"]`).textContent;
    });

    document.querySelectorAll('a[data-self-link]').forEach((link) => {
      const article = link.closest('article[id]');
      if (!article) return;

      link.href = `#${article.id}`;
    })
    return texts;
  }

  let content;
  try {
    content = await load(preferred).catch((error) => {
      if (preferred === FALLBACK) throw error;
      console.warn(error);
      return load(FALLBACK);
    });
  } catch (error) {
    console.error(error);
    document.getElementById("load-error").hidden = false;
    return;
  }
  document.documentElement.lang = content.locale;
  startFeed(content.locale, inject(content.page));
})();
