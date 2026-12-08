import { ReservationStatus } from "../core/constants.js";
import { getStore, updateStore } from "../core/store.js";
import {
  cancelUnpaidReservation,
  executeCheckout,
  triggerNoShow,
} from "../core/processEngine.js";

const dateTimeFormatter = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "medium",
  timeStyle: "short",
});

const dateFormatter = new Intl.DateTimeFormat("cs-CZ", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
});

const selectedReservations = {
  unpaid: "",
  noShow: "",
  checkout: "",
};

let isOpen = false;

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

function reservationOption(reservation, store) {
  const room = store.rooms.find((item) => item.id === reservation.pokojId);
  const arrival = new Date(`${reservation.datumPrijezdu}T12:00:00`);
  const arrivalLabel = Number.isNaN(arrival.getTime())
    ? reservation.datumPrijezdu
    : dateFormatter.format(arrival);
  return {
    value: reservation.id,
    label: `${reservation.id} · pokoj č. ${room?.cislo ?? "?"} · příjezd ${arrivalLabel}`,
  };
}

function renderReservationSelect(name, label, reservations, store) {
  const selectedId = selectedReservations[name];
  return `
    <label class="field simulator-field" for="simulator-${name}">
      ${label}
      <select id="simulator-${name}" name="rezervaceId" ${reservations.length ? "" : "disabled"} required>
        <option value="">${reservations.length ? "Vyberte rezervaci" : "Žádná odpovídající rezervace"}</option>
        ${reservations.map((reservation) => {
    const option = reservationOption(reservation, store);
    return `<option value="${escapeHtml(option.value)}" ${option.value === selectedId ? "selected" : ""}>${escapeHtml(option.label)}</option>`;
  }).join("")}
      </select>
    </label>
  `;
}

function renderTimerAction({ name, label, buttonLabel, reservations, store }) {
  return `
    <form class="simulator-event-form" data-event="${name}">
      ${renderReservationSelect(name, label, reservations, store)}
      <button class="button button--secondary" type="submit" ${reservations.length ? "" : "disabled"}>
        ${buttonLabel}
      </button>
    </form>
  `;
}

function renderAuditLog(store) {
  const entries = [...store.auditLog]
    .map((entry, index) => ({ entry, index }))
    .sort((left, right) =>
      new Date(right.entry.timestamp) - new Date(left.entry.timestamp) ||
      right.index - left.index)
    .map(({ entry }) => entry);
  if (!entries.length) {
    return '<p class="empty-state">Zatím nejsou zaznamenány žádné události.</p>';
  }
  return `
    <ol class="simulator-audit-list">
      ${entries.map((entry) => `
        <li class="simulator-audit-entry">
          <div class="simulator-audit-entry__meta">
            <time datetime="${escapeHtml(entry.timestamp)}">${formatDateTime(entry.timestamp)}</time>
            <code class="simulator-bpmn-id">${escapeHtml(entry.bpmnTask)}</code>
          </div>
          <p>${escapeHtml(entry.popis)}</p>
        </li>
      `).join("")}
    </ol>
  `;
}

function updateLauncherVisibility(root) {
  const launcher = root.querySelector(".simulator-launcher");
  if (!launcher) return;
  launcher.hidden = false;
  if (!document.body.classList.contains("body--cleaner")) return;

  const launcherBounds = launcher.getBoundingClientRect();
  launcher.hidden = [...document.querySelectorAll(".cleaner-view button")]
    .filter((button) => button.getClientRects().length > 0)
    .some((button) => {
      const bounds = button.getBoundingClientRect();
      return bounds.left < launcherBounds.right &&
        bounds.right > launcherBounds.left &&
        bounds.top < launcherBounds.bottom &&
        bounds.bottom > launcherBounds.top;
    });
}

export function renderSimulatorPanel(root) {
  const store = getStore();
  const unpaid = store.reservations.filter((item) =>
    item.stav === ReservationStatus.CEKA_NA_PLATBU);
  const confirmed = store.reservations.filter((item) =>
    item.stav === ReservationStatus.POTVRZENA);
  const inProgress = store.reservations.filter((item) =>
    item.stav === ReservationStatus.PROBIHAJICI);

  root.innerHTML = `
    <button
      class="simulator-launcher"
      type="button"
      aria-controls="simulator-drawer"
      aria-expanded="${isOpen}"
      data-simulator-action="toggle"
    >Simulátor IS &amp; BPMN Log</button>
    <aside
      class="simulator-drawer"
      id="simulator-drawer"
      aria-labelledby="simulator-title"
      ${isOpen ? "" : "hidden"}
    >
      <header class="simulator-drawer__header">
        <div>
          <p class="eyebrow">Testovací nástroje</p>
          <h2 id="simulator-title">Simulátor IS &amp; BPMN Log</h2>
        </div>
        <button class="simulator-close" type="button" aria-label="Zavřít simulátor" data-simulator-action="close">&times;</button>
      </header>
      <section class="simulator-section" aria-labelledby="simulator-timers-title">
        <h3 id="simulator-timers-title">A) Časové události Hotelového IS</h3>
        ${renderTimerAction({
    name: "unpaid",
    label: "Rezervace čekající na platbu",
    buttonLabel: "Vypršela 1 hodina bez platby (Task_IS_Zrusit)",
    reservations: unpaid,
    store,
  })}
        ${renderTimerAction({
    name: "noShow",
    label: "Potvrzená rezervace pro No-show",
    buttonLabel: "Vypršela lhůta check-inu – No-show (Task_IS_Noshow)",
    reservations: confirmed,
    store,
  })}
        ${renderTimerAction({
    name: "checkout",
    label: "Probíhající rezervace pro check-out",
    buttonLabel: "Nastalo 10:00 – Auto check-out (Catch_Timer_Checkout)",
    reservations: inProgress,
    store,
  })}
      </section>
      <section class="simulator-section" aria-labelledby="simulator-outages-title">
        <h3 id="simulator-outages-title">B) Výpadky externích služeb</h3>
        <label class="simulator-switch">
          <span>Výpadek chytrého zámku</span>
          <input type="checkbox" data-simulator-flag="lockOutage" ${store.simulationFlags.lockOutage ? "checked" : ""}>
        </label>
        <label class="simulator-switch">
          <span>Výpadek internetu</span>
          <input type="checkbox" data-simulator-flag="networkOutage" ${store.simulationFlags.networkOutage ? "checked" : ""}>
        </label>
      </section>
      <section class="simulator-section simulator-audit" aria-labelledby="simulator-audit-title">
        <h3 id="simulator-audit-title">C) Živý BPMN auditní log</h3>
        ${renderAuditLog(store)}
      </section>
    </aside>
  `;
  updateLauncherVisibility(root);
}

function reportError(error) {
  const message = error instanceof Error ? error.message : String(error);
  if (typeof globalThis.showToast === "function") {
    globalThis.showToast(`Simulaci se nepodařilo provést: ${message}`, "error");
  }
}

function runTimerAction(form) {
  const name = form.dataset.event;
  const reservationId = form.elements.namedItem("rezervaceId").value;
  if (!reservationId) {
    globalThis.showToast?.("Nejprve vyberte rezervaci.", "error");
    return;
  }
  try {
    if (name === "unpaid") {
      cancelUnpaidReservation(reservationId);
      globalThis.showToast?.("Neuhrazená rezervace byla zrušena.", "success");
    } else if (name === "noShow") {
      triggerNoShow(reservationId);
      globalThis.showToast?.("No-show bylo zpracováno a PIN deaktivován.", "success");
    } else if (name === "checkout") {
      executeCheckout(reservationId, true);
      globalThis.showToast?.("Časovač check-outu byl spuštěn; pokoj byl předán k úklidu.", "success");
    }
  } catch (error) {
    reportError(error);
  }
}

export function bindSimulatorPanel(root) {
  window.addEventListener("scroll", () => updateLauncherVisibility(root), { passive: true });
  window.addEventListener("resize", () => updateLauncherVisibility(root));

  root.addEventListener("click", (event) => {
    const button = event.target.closest("[data-simulator-action]");
    if (!button) return;
    if (button.dataset.simulatorAction === "toggle") {
      isOpen = !isOpen;
      renderSimulatorPanel(root);
    } else if (button.dataset.simulatorAction === "close") {
      isOpen = false;
      renderSimulatorPanel(root);
    }
  });

  root.addEventListener("change", (event) => {
    const input = event.target.closest("[data-simulator-flag]");
    if (input) {
      const flag = input.dataset.simulatorFlag;
      if (!["lockOutage", "networkOutage"].includes(flag)) return;
      try {
        updateStore((store) => {
          store.simulationFlags[flag] = input.checked;
        });
      } catch (error) {
        reportError(error);
      }
      return;
    }

    const select = event.target.closest(".simulator-field select");
    if (select) {
      const form = select.closest(".simulator-event-form");
      if (form && Object.hasOwn(selectedReservations, form.dataset.event)) {
        selectedReservations[form.dataset.event] = select.value;
      }
    }
  });

  root.addEventListener("submit", (event) => {
    const form = event.target;
    if (!form.matches(".simulator-event-form")) return;
    event.preventDefault();
    runTimerAction(form);
  });
}
