// Loads the Support Copilot widget from the demo API and links the demo dashboard.
// Locally (make the demo stack, page on :8090) it uses the local API and admin.
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = local ? "http://localhost:8000" : "https://rag-support-copilot-api.onrender.com";
  var ADMIN = local ? "http://localhost:3000" : "https://rag-support-copilot-admin.vercel.app";

  var s = document.createElement("script");
  s.src = API + "/widget.js";
  s.async = true;
  s.setAttribute("data-bot-id", "default");
  document.body.appendChild(s);

  var note = document.querySelector(".demo-note");
  if (note) {
    var a = document.createElement("a");
    a.href = ADMIN + "/login";
    a.textContent = "See the admin dashboard";
    note.appendChild(document.createTextNode(" · "));
    note.appendChild(a);
  }
})();
