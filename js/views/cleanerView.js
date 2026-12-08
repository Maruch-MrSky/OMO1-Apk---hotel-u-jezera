import {
  BpmnId,
  CleaningResult,
  RoomState,
  STATUS_BADGE_CLASSES,
  STATUS_LABELS,
} from "../core/constants.js";
import { getStore } from "../core/store.js";
import {
  completeCleaning,
  reportGuestStillInRoom,
} from "../core/processEngine.js";

const dateTimeFormatter = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "medium",
  timeStyle: "short",
});

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

function formatDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? escapeHtml(value) : dateTimeFormatter.format(date);
}

function localDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function completionTime(cleaning, store) {
  const createdAt = new Date(cleaning.vytvoreno).getTime();
  const audit = store.auditLog
    .filter((entry) =>
      entry.bpmnTask === BpmnId.UKL_POTVRDIT &&
      entry.pokojId === cleaning.pokojId &&
      new Date(entry.timestamp).getTime() >= createdAt)
    .sort((left, right) => new Date(left.timestamp) - new Date(right.timestamp))[0];
  return audit?.timestamp ?? cleaning.vytvoreno;
}

function statusBadge(status) {
  return `<span class="${STATUS_BADGE_CLASSES[status] ?? "badge badge--neutral"}">${escapeHtml(STATUS_LABELS[status] ?? status)}</span>`;
}

function renderTask(cleaning, room) {
  const exceptionReported = cleaning.vyjimka === "HOST_V_POKOJI";
  return `
    <article class="cleaner-task" data-cleaning-card="${escapeHtml(cleaning.id)}">
      <div class="cleaner-task__heading">
        <div>
          <p class="eyebrow">Pokoj č. ${escapeHtml(room.cislo)}</p>
          <h2>${escapeHtml(room.popis || "Hotelový pokoj")}</h2>
        </div>
        ${statusBadge(cleaning.vysledek)}
      </div>
      <p class="cleaner-task__capacity">Kapacita: ${escapeHtml(room.kapacita)} ${room.kapacita === 1 ? "osoba" : "osoby"}</p>
      <p class="cleaner-task__time"><strong>Zadáno:</strong> ${formatDateTime(cleaning.vytvoreno)}</p>
      ${cleaning.poznamka ? `<p class="cleaner-task__note"><strong>Poznámka:</strong> ${escapeHtml(cleaning.poznamka)}</p>` : ""}
      ${exceptionReported
    ? '<p class="cleaner-task__reported" role="status">Recepce byla upozorněna, že host je stále na pokoji.</p>'
    : ""}
      <div class="cleaner-task__actions">
        <button class="button button--primary" type="button" data-action="clean" data-cleaning-id="${escapeHtml(cleaning.id)}">
          Uklizeno bez závad
        </button>
        <button class="button button--secondary" type="button" data-action="open-defect" data-cleaning-id="${escapeHtml(cleaning.id)}" aria-expanded="false">
          Nahlásit závadu
        </button>
        ${exceptionReported ? "" : `
          <button class="button button--secondary" type="button" data-action="report-host" data-cleaning-id="${escapeHtml(cleaning.id)}">
            Host je stále na pokoji
          </button>
        `}
      </div>
      <form class="cleaner-defect-form" data-cleaning-id="${escapeHtml(cleaning.id)}" hidden>
        <label class="field" for="defect-note-${escapeHtml(cleaning.id)}">
          Popis závady <span aria-hidden="true">*</span>
          <textarea id="defect-note-${escapeHtml(cleaning.id)}" name="poznamka" rows="3" required maxlength="500"></textarea>
        </label>
        <button class="button button--danger" type="submit">Odeslat závadu a zablokovat pokoj</button>
      </form>
      <p class="cleaner-task__feedback" data-feedback-for="${escapeHtml(cleaning.id)}" role="alert" hidden></p>
    </article>
  `;
}

function renderHistory(store, employeeId) {
  const today = localDateKey(new Date());
  const completed = store.cleanings
    .filter((cleaning) =>
      cleaning.uklizeckaId === employeeId &&
      [CleaningResult.BEZ_ZAVAD, CleaningResult.ZAVADA].includes(cleaning.vysledek))
    .map((cleaning) => ({ cleaning, completedAt: completionTime(cleaning, store) }))
    .filter(({ completedAt }) => localDateKey(completedAt) === today)
    .sort((left, right) => new Date(right.completedAt) - new Date(left.completedAt));

  if (!completed.length) {
    return '<p class="empty-state">Dnes zatím nemáte dokončený žádný úklid.</p>';
  }

  return `
    <ul class="cleaner-history">
      ${completed.map(({ cleaning, completedAt }) => {
    const room = store.rooms.find((item) => item.id === cleaning.pokojId);
    if (!room) return "";
    return `
          <li class="cleaner-history__item">
            <div class="cleaner-history__top">
              <strong>Pokoj č. ${escapeHtml(room.cislo)}</strong>
              <span class="${cleaning.vysledek === CleaningResult.BEZ_ZAVAD ? "cleaner-history__result--success" : "cleaner-history__result--defect"}">
                ${cleaning.vysledek === CleaningResult.BEZ_ZAVAD ? "Bez závad" : "Závada"}
              </span>
            </div>
            <time datetime="${escapeHtml(completedAt)}">${formatDateTime(completedAt)}</time>
            ${cleaning.poznamka ? `<p>${escapeHtml(cleaning.poznamka)}</p>` : ""}
          </li>
        `;
  }).join("")}
    </ul>
  `;
}

export function renderCleanerView(employee) {
  const store = getStore();
  const activeTasks = store.cleanings
    .filter((cleaning) =>
      cleaning.vysledek === CleaningResult.CEKA &&
      store.rooms.some((room) => room.id === cleaning.pokojId && room.stav === RoomState.UKLID))
    .sort((left, right) => new Date(left.vytvoreno) - new Date(right.vytvoreno));

  return `
    <div class="cleaner-view">
      ${store.simulationFlags.networkOutage
    ? `<div class="cleaner-offline-banner" role="alert">
          <strong>Offline – výpadek připojení.</strong>
          <span>Dokončení ani závadu nelze uložit. Záznam nebude odeslán a stav pokoje se nezmění.</span>
        </div>`
    : ""}
      <header class="page-heading cleaner-page-heading">
        <p class="eyebrow">Pracovní přehled</p>
        <h1>Úklid pokojů</h1>
        <p>Aktuální úkoly a dnešní dokončené úklidy.</p>
      </header>
      <section class="cleaner-section" aria-labelledby="cleaner-tasks-title">
        <div class="cleaner-section__heading">
          <h2 id="cleaner-tasks-title">Pokoje k úklidu</h2>
          <span class="cleaner-task-count">${activeTasks.length}</span>
        </div>
        <div class="cleaner-task-list">
          ${activeTasks.length
    ? activeTasks.map((cleaning) => {
      const room = store.rooms.find((item) => item.id === cleaning.pokojId);
      return room ? renderTask(cleaning, room) : "";
    }).join("")
    : '<p class="empty-state">Momentálně nejsou žádné pokoje čekající na úklid.</p>'}
        </div>
      </section>
      <section class="cleaner-section cleaner-history-section" aria-labelledby="cleaner-history-title">
        <div class="cleaner-section__heading">
          <h2 id="cleaner-history-title">Dokončené úklidy dnes</h2>
        </div>
        ${renderHistory(store, employee.id)}
      </section>
    </div>
  `;
}

function showFeedback(root, cleaningId, message) {
  const feedback = [...root.querySelectorAll("[data-feedback-for]")]
    .find((element) => element.dataset.feedbackFor === cleaningId);
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = false;
}

function showSaveError(root, cleaningId, error) {
  if (getStore().simulationFlags.networkOutage) {
    showFeedback(
      root,
      cleaningId,
      `Záznam nebyl odeslán a stav pokoje se nezměnil. ${error.message}`,
    );
    return;
  }
  showFeedback(root, cleaningId, error.message || "Úkon se nepodařilo uložit.");
}

function notify(message, type) {
  if (typeof globalThis.showToast === "function") {
    globalThis.showToast(message, type);
  }
}

export function bindCleanerView(root, employee) {
  root.addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || !root.contains(button)) return;

    const { action, cleaningId } = button.dataset;
    if (action === "open-defect") {
      const form = [...root.querySelectorAll(".cleaner-defect-form")]
        .find((element) => element.dataset.cleaningId === cleaningId);
      if (!form) return;
      form.hidden = !form.hidden;
      button.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) form.querySelector("textarea").focus();
      return;
    }

    if (action === "clean") {
      try {
        completeCleaning({
          uklidId: cleaningId,
          uklizeckaId: employee.id,
          bezZavad: true,
        });
        notify("Úklid uložen. Pokoj je nyní volný.", "success");
      } catch (error) {
        showSaveError(root, cleaningId, error);
      }
      return;
    }

    if (action === "report-host") {
      try {
        reportGuestStillInRoom({ uklidId: cleaningId, uklizeckaId: employee.id });
        notify("Recepce byla upozorněna, že host je stále na pokoji.", "success");
      } catch (error) {
        showFeedback(root, cleaningId, error.message || "Výjimku se nepodařilo nahlásit.");
      }
    }
  });

  root.addEventListener("input", (event) => {
    if (event.target.matches(".cleaner-defect-form textarea")) {
      event.target.setCustomValidity("");
    }
  });

  root.addEventListener("submit", (event) => {
    const form = event.target;
    if (!form.matches(".cleaner-defect-form")) return;
    event.preventDefault();

    const note = form.elements.namedItem("poznamka").value.trim();
    if (!note) {
      const textarea = form.elements.namedItem("poznamka");
      textarea.setCustomValidity("Popis závady je povinný.");
      textarea.reportValidity();
      return;
    }

    try {
      completeCleaning({
        uklidId: form.dataset.cleaningId,
        uklizeckaId: employee.id,
        bezZavad: false,
        poznamka: note,
      });
      notify("Závada nahlášena. Pokoj byl předán do údržby.", "success");
    } catch (error) {
      showSaveError(root, form.dataset.cleaningId, error);
    }
  });
}
