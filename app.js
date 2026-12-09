const main = document.querySelector("#main");
const sectionLinks = document.querySelectorAll(".section-nav a");
const sectionTitles = {"/packages": "Packages", "/payments": "Payments", "/settings": "Settings"};
const themeKey = "costco-love-theme";
let theme = "system";
let renderVersion = 0;
let hasUnsavedChanges;
const unsavedWarning = "You have unsaved changes. Leave without saving?";

function applyTheme(value) {
  theme = value === "light" || value === "dark" ? value : "system";
  document.documentElement.dataset.theme = theme;
}

try {
  applyTheme(localStorage.getItem(themeKey));
} catch {
  applyTheme("system");
}

async function request(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The request could not be completed.");
  return result;
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function show(template) {
  main.replaceChildren(document.querySelector(template).content.cloneNode(true));
}

function setOptions(select, statuses) {
  select.replaceChildren(...statuses.map(status => new Option(status.label, status.value)));
}

function statusOptions(statuses) {
  return statuses.map(status => ({ label: status, value: status }));
}

function showSettings() {
  show("#settings-template");
  const select = document.querySelector("#theme-select");
  select.value = theme;
  select.addEventListener("change", () => {
    applyTheme(select.value);
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      // The theme still applies when this browser blocks storage.
    }
  });
}

function showList({ statuses, campaigns }) {
  show("#list-template");
  const search = document.querySelector("#search");
  const filter = document.querySelector("#filter");
  const results = document.querySelector("#results");
  const statusForm = document.querySelector("#status-form");

  function updateFilter() {
    const selected = filter.value;
    setOptions(filter, [{ label: "All statuses", value: "" }, ...statusOptions(statuses)]);
    filter.value = selected;
  }

  function updateResults() {
    const query = search.value.trim().toLowerCase();
    const items = campaigns.filter(campaign =>
      (!filter.value || campaign.status === filter.value) &&
      [campaign.name, campaign.brand].some(value => value.toLowerCase().includes(query))
    );
    if (!items.length) {
      results.replaceChildren(element("p", campaigns.length ? "No campaigns match your filters." : "No campaigns yet. Add your first campaign to get started.", "empty"));
      return;
    }

    const heading = element("div", "", "list-head");
    for (const label of ["Campaign", "Status", "Go live"]) heading.append(element("span", label));
    const list = element("ul", "", "campaign-list");
    for (const campaign of items) {
      const row = document.createElement("li");
      const link = element("a", "", "campaign-row");
      link.href = "#/campaign/" + encodeURIComponent(campaign.id);
      const title = element("span", "", "campaign-title");
      title.append(element("strong", campaign.name));
      if (campaign.brand) title.append(element("small", campaign.brand));
      const status = element("span", campaign.status, "status");
      status.dataset.status = campaign.status;
      const date = campaign.goLive
        ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(campaign.goLive))
        : "—";
      link.append(title, status, element("span", date, "date"));
      row.append(link);
      list.append(row);
    }
    results.replaceChildren(heading, list);
  }

  search.addEventListener("input", updateResults);
  filter.addEventListener("change", updateResults);
  statusForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = statusForm.querySelector("button");
    const feedback = statusForm.querySelector(".feedback");
    button.disabled = true;
    try {
      statuses = await request("/api/statuses", Object.fromEntries(new FormData(statusForm)));
      updateFilter();
      statusForm.reset();
      feedback.textContent = "Status added.";
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  updateFilter();
  updateResults();
}

function showDetail(statuses, campaign) {
  show("#detail-template");
  const heading = main.querySelector("h1");
  heading.textContent = campaign?.name || "New campaign";
  const form = document.querySelector("#campaign-form");
  const notice = form.querySelector(".save-notice span");
  let noticeTimer;
  setOptions(form.elements.status, statusOptions(statuses));
  for (const [field, value] of Object.entries(campaign || {})) {
    const input = form.elements.namedItem(field);
    if (input) input.value = value;
  }
  let savedForm = JSON.stringify([...new FormData(form)]);
  hasUnsavedChanges = () => JSON.stringify([...new FormData(form)]) !== savedForm;

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const feedback = form.querySelector(".feedback");
    const button = form.querySelector("button");
    button.disabled = true;
    feedback.textContent = "";
    clearTimeout(noticeTimer);
    notice.textContent = "";
    try {
      const entries = [...new FormData(form)];
      const data = Object.fromEntries(entries);
      if (campaign) data.id = campaign.id;
      const saved = await request("/api/campaigns", data);
      if (!form.isConnected) return;
      savedForm = JSON.stringify(entries);
      if (!campaign) history.replaceState(null, "", "#/campaign/" + encodeURIComponent(saved.id));
      campaign = saved;
      heading.textContent = saved.name;
      notice.textContent = "Campaign Saved";
      noticeTimer = setTimeout(() => { notice.textContent = ""; }, 4000);
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

async function render() {
  hasUnsavedChanges = undefined;
  const version = ++renderVersion;
  const route = location.hash.slice(1) || "/";
  const sectionTitle = Object.hasOwn(sectionTitles, route) ? sectionTitles[route] : undefined;
  const sectionHash = sectionTitle ? "#" + route : "#/";
  document.title = "Costco Love | " + (sectionTitle || "Campaigns");
  for (const link of sectionLinks) {
    if (link.hash === sectionHash) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (route === "/settings") return showSettings();
  if (sectionTitle) {
    const heading = element("div", "", "page-heading");
    heading.append(element("h1", sectionTitle));
    const panel = element("section", "", "panel");
    panel.append(element("p", sectionTitle + " are coming later.", "empty"));
    main.replaceChildren(heading, panel);
    return;
  }
  main.replaceChildren(element("p", "Loading campaigns…"));
  try {
    const data = await request("/api/campaigns");
    if (version !== renderVersion) return;
    if (route === "/") return showList(data);
    if (route === "/new") return showDetail(data.statuses);
    const campaign = data.campaigns.find(item => route === "/campaign/" + encodeURIComponent(item.id));
    if (campaign) return showDetail(data.statuses, campaign);
    const back = element("a", "← All campaigns", "back");
    back.href = "#/";
    main.replaceChildren(back, element("h1", "Campaign not found"));
  } catch (error) {
    if (version === renderVersion) main.replaceChildren(element("p", error.message));
  }
}

document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href^="#/"]');
  if (!link || link.hash === location.hash || !hasUnsavedChanges?.()) return;
  event.preventDefault();
  if (window.confirm(unsavedWarning)) {
    history.pushState(null, "", link.hash);
    render();
  }
});

window.addEventListener("hashchange", event => {
  if (hasUnsavedChanges?.() && !window.confirm(unsavedWarning)) {
    history.pushState(null, "", event.oldURL);
    return;
  }
  render();
});

window.addEventListener("beforeunload", event => {
  if (!hasUnsavedChanges?.()) return;
  event.preventDefault();
  event.returnValue = "";
});

render();
