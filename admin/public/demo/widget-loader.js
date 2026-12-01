// Loads the Support Copilot widget from the demo API and links the demo dashboard.
// Served by the admin app at /demo; locally it uses the API on :8000.
(function () {
  var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var API = local ? "http://localhost:8000" : "https://rag-support-copilot-api.onrender.com";

  var s = document.createElement("script");
  s.src = API + "/widget.js";
  s.async = true;
  s.setAttribute("data-bot-id", "default");
  document.body.appendChild(s);

  var note = document.querySelector(".demo-note");
  if (note) {
    var a = document.createElement("a");
    a.href = "/login";
    a.textContent = "See the admin dashboard";
    note.appendChild(document.createTextNode(" · "));
    note.appendChild(a);
  }
})();
