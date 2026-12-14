(function () {
  var KEY = "rq_demo_mode";
  var PATH = "/topics/topic-ai-agents";
  function armDemo() {
    try {
      localStorage.setItem(KEY, "1");
    } catch (e) {}
  }
  try {
    if (location.pathname === PATH) {
      armDemo();
    }
    // The static first-run link is clickable before React mounts. Keep a
    // valid lesson task handoff through that early demo entry as well.
    if (location.pathname === "/tasks") {
      var params = new URLSearchParams(location.search);
      if (params.get("source") === "learning-platform" && (params.get("title") || "").trim()) {
        var entryLink = document.querySelector("#rq-static-gate [data-rq-demo-entry]");
        if (entryLink) entryLink.setAttribute("href", location.pathname + location.search + location.hash);
      }
    }
  } catch (e) {}
  document.addEventListener(
    "click",
    function (event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var entry = target.closest("[data-rq-demo-entry]");
      if (!entry) return;
      armDemo();
      // Real link: let navigation proceed after arming.
      // Button fallback: assign explicitly.
      if (entry.tagName !== "A") {
        event.preventDefault();
        location.assign(PATH);
      }
    },
    true,
  );
})();
