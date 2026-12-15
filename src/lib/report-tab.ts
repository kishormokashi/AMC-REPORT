/**
 * The browser tab a PDF report opens in. Open it directly in the click: after waiting for data the
 * browser would block it as a pop-up. Null when it is blocked, or when the browser cannot show PDFs
 * (most phones); the report is then downloaded instead.
 */
export function openReportTab(clientName: string): Window | null {
  if (navigator.pdfViewerEnabled === false) return null;
  const tab = window.open("", "_blank");
  if (!tab) return null;
  const doc = tab.document;
  doc.documentElement.lang = "en";
  doc.title = `${clientName} AMC report`;

  const style = doc.createElement("style");
  style.textContent = `
    body { margin: 0; height: 100vh; display: flex; flex-direction: column; background: #f8f7fd; color: #25242a;
      font: 14px Sora, system-ui, sans-serif; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 10px 20px;
      background: linear-gradient(90deg, #17008a, #8100ba); color: #fff; }
    b { font-weight: 600; overflow-wrap: anywhere; }
    a { flex: none; background: #fff; color: #17008a; padding: 8px 16px; border-radius: 8px; font-weight: 600; text-decoration: none; }
    a:focus-visible { outline: 2px solid #fcba0a; outline-offset: 2px; }
    p { margin: auto; }
    iframe { flex: 1; border: 0; width: 100%; }`;
  doc.head.append(style);

  const header = doc.createElement("header");
  const name = doc.createElement("b");
  name.textContent = doc.title;
  header.append(name);
  const wait = doc.createElement("p");
  wait.setAttribute("role", "status");
  wait.textContent = "Preparing the report…";
  doc.body.append(header, wait);
  return tab;
}

/** Shows the PDF, with a download button that gives the file its proper name. */
export function showReport(tab: Window, pdf: Blob, fileName: string) {
  const doc = tab.document;
  // Made by the new tab itself, so it keeps working after the app is closed or reloaded.
  const url = (tab as Window & typeof globalThis).URL.createObjectURL(pdf);
  const link = doc.createElement("a");
  link.href = url;
  link.download = fileName;
  link.textContent = "Download PDF";
  doc.querySelector("header")?.append(link);
  const frame = doc.createElement("iframe");
  frame.title = doc.title;
  frame.src = url;
  doc.querySelector("p")?.replaceWith(frame);
}
