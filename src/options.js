const input = document.getElementById("copy-pdf");

chrome.storage.local.get({ copyPdf: false }, (stored) => {
  input.checked = Boolean(stored && stored.copyPdf);
});

input.addEventListener("change", () => {
  chrome.storage.local.set({ copyPdf: input.checked });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.copyPdf) return;
  input.checked = Boolean(changes.copyPdf.newValue);
});
