import { Role, STATUS_LABELS } from "./core/constants.js";
import { getStore, resetStore, subscribe } from "./core/store.js";
import { bindCleanerView, renderCleanerView } from "./views/cleanerView.js";
import { bindGuestView, renderGuestView } from "./views/guestView.js";
import { bindReceptionView, renderReceptionView } from "./views/receptionView.js";
import { bindSimulatorPanel, renderSimulatorPanel } from "./views/simulatorPanel.js";

const appRoot = document.getElementById("app-root");
const roleSelect = document.getElementById("role-select");
const userSelect = document.getElementById("user-select");
const outageIndicator = document.getElementById("outage-indicator");
const modalRoot = document.getElementById("modal-root");
const toastContainer = document.getElementById("toast-container");
const simulatorRoot = document.createElement("div");
simulatorRoot.id = "simulator-root";
document.body.append(simulatorRoot);

let activeRole = Role.HOST;
let activeUserId = "";

export function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast--${["success", "error"].includes(type) ? type : "info"}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  toast.textContent = String(message);
  toastContainer.append(toast);
  window.setTimeout(() => {
    if (toast.isConnected) toast.remove();
  }, 4500);
}

export function closeModal() {
  if (modalRoot.open) modalRoot.close();
  modalRoot.replaceChildren();
}

export function openModal(title, htmlContent) {
  modalRoot.innerHTML = `
    <section class="modal__panel" aria-modal="true" role="document">
      <header class="modal__header">
        <h2 id="modal-title"></h2>
        <button class="modal__close" type="button" aria-label="Zavřít okno">&times;</button>
      </header>
      <div class="modal__content"></div>
    </section>
  `;
  modalRoot.querySelector("#modal-title").textContent = title;
  modalRoot.querySelector(".modal__content").innerHTML = htmlContent;
  modalRoot.querySelector(".modal__close").addEventListener("click", closeModal);
  modalRoot.onclick = (event) => {
    if (event.target === modalRoot) closeModal();
  };
  modalRoot.showModal();
  return modalRoot;
}

globalThis.showToast = showToast;
globalThis.openModal = openModal;
globalThis.closeModal = closeModal;

function usersForRole(role) {
  const store = getStore();
  if (role === Role.HOST) return store.guests;
  return store.employees.filter((employee) => employee.role === role && employee.aktivni);
}

function userLabel(user) {
  return `${user.jmeno} ${user.prijmeni}`;
}

function updateUserOptions() {
  const users = usersForRole(activeRole);
  const currentUser = users.find((user) => user.id === activeUserId);
  if (!currentUser) activeUserId = users[0]?.id ?? "";
  userSelect.replaceChildren(...users.map((user) => {
    const option = document.createElement("option");
    option.value = user.id;
    option.textContent = userLabel(user);
    option.selected = user.id === activeUserId;
    return option;
  }));
  userSelect.disabled = users.length < 2;
}

function renderOutageIndicator() {
  const flags = getStore().simulationFlags;
  const activeOutages = [];
  if (flags.lockOutage) activeOutages.push("Výpadek chytrého zámku");
  if (flags.networkOutage) activeOutages.push("Výpadek sítě");
  outageIndicator.hidden = activeOutages.length === 0;
  outageIndicator.textContent = activeOutages.length
    ? `Simulátor: ${activeOutages.join(" · ")}`
    : "";
}

function renderActiveView() {
  document.body.classList.toggle("body--cleaner", activeRole === Role.UKLIZECKA);
  updateUserOptions();
  renderOutageIndicator();
  const user = usersForRole(activeRole).find((candidate) => candidate.id === activeUserId);
  if (!user) {
    appRoot.innerHTML = '<p class="empty-state">Pro tuto roli není dostupný žádný aktivní uživatel.</p>';
    renderSimulatorPanel(simulatorRoot);
    return;
  }
  if (activeRole === Role.HOST) {
    appRoot.innerHTML = renderGuestView(user);
    bindGuestView(appRoot, user);
  } else if (activeRole === Role.RECEPCNI) {
    appRoot.innerHTML = renderReceptionView(user);
    bindReceptionView(appRoot, user);
  } else if (activeRole === Role.UKLIZECKA) {
    appRoot.innerHTML = renderCleanerView(user);
    bindCleanerView(appRoot, user);
  }
  renderSimulatorPanel(simulatorRoot);
}

roleSelect.addEventListener("change", () => {
  activeRole = roleSelect.value;
  activeUserId = "";
  renderActiveView();
});

userSelect.addEventListener("change", () => {
  activeUserId = userSelect.value;
  renderActiveView();
});

document.getElementById("reset-demo").addEventListener("click", () => {
  try {
    resetStore();
    showToast("Demo data byla obnovena.", "success");
  } catch (error) {
    showToast(`Data se nepodařilo obnovit: ${error.message}`, "error");
  }
});

bindSimulatorPanel(simulatorRoot);

subscribe(() => {
  renderActiveView();
});

renderActiveView();
