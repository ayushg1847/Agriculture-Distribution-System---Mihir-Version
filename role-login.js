function $(selector) { return document.querySelector(selector); }

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function showMessage(text, isError = false) {
  const node = $("#message");
  node.textContent = text;
  node.style.color = isError ? "#8b2d1f" : "#1f6f4a";
}

async function bootstrap() {
  const role = document.body.dataset.role;
  $("#loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData($("#loginForm"));
    const payload = Object.fromEntries(form.entries());
    payload.role = role;
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
      showMessage("Login successful. Redirecting...");
      window.location.href = "/dashboard.html";
    } catch (error) {
      showMessage(error.message, true);
    }
  });
}

bootstrap();
