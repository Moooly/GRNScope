export const WEBSITE_FONT_FAMILY = "Arial, Helvetica, sans-serif";
export type FileSink = (blob: Blob, filename: string) => void;

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCsv(
  filename: string,
  rows: Array<Array<string | number | null | undefined>>,
  emit: FileSink = downloadBlob,
) {
  const content = rows
    .map((row) =>
      row
        .map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`)
        .join(","),
    )
    .join("\n");
  emit(
    new Blob([content], { type: "text/csv;charset=utf-8" }),
    filename,
  );
}

function serializedSvg(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  // Screen-only marks (hover bands, selection outlines) never reach a file.
  clone.querySelectorAll("[data-ui]").forEach((node) => node.remove());
  // Selection colours revert to the figure's plain colours in exports.
  clone.querySelectorAll<SVGElement>("[data-export-fill]").forEach((node) => node.setAttribute("fill", node.dataset.exportFill ?? ""));
  clone.querySelectorAll<SVGElement>("[data-export-stroke]").forEach((node) => node.setAttribute("stroke", node.dataset.exportStroke ?? ""));
  clone.querySelectorAll<SVGElement>("[data-export-weight]").forEach((node) => node.setAttribute("font-weight", node.dataset.exportWeight ?? ""));
  // XMLSerializer writes the SVG namespace on the outermost element.
  clone.removeAttribute("xmlns");
  clone.style.fontFamily = WEBSITE_FONT_FAMILY;

  const viewBox = clone.viewBox.baseVal;
  const viewBoxX = viewBox?.x || 0;
  const viewBoxY = viewBox?.y || 0;
  const width =
    viewBox?.width || svg.getBoundingClientRect().width || svg.clientWidth || 1200;
  const baseHeight =
    viewBox?.height || svg.getBoundingClientRect().height || svg.clientHeight || 800;
  const exportOnlyGroups = Array.from(
    clone.querySelectorAll<SVGElement>("[data-export-only]"),
  );
  const extraHeight = exportOnlyGroups.reduce((maximum, group) => {
    const value = Number(group.dataset.exportExtraHeight ?? 0);
    return Number.isFinite(value) ? Math.max(maximum, value) : maximum;
  }, 0);
  const height = baseHeight + extraHeight;

  if (extraHeight > 0) {
    clone.setAttribute(
      "viewBox",
      `${viewBoxX} ${viewBoxY} ${width} ${height}`,
    );
    exportOnlyGroups.forEach((group) => {
      group.style.removeProperty("display");
      group.removeAttribute("data-export-only");
      group.removeAttribute("data-export-extra-height");
    });
  }

  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  if (!clone.querySelector("rect[data-export-background]")) {
    const background = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "rect",
    );
    background.setAttribute("data-export-background", "true");
    background.setAttribute("x", "0");
    background.setAttribute("y", "0");
    background.setAttribute("width", "100%");
    background.setAttribute("height", "100%");
    background.setAttribute("fill", "white");
    clone.insertBefore(background, clone.firstChild);
  }
  // Export annotations independently of page styles, transient focus and zoom controls.
  clone.querySelectorAll("[tabindex]").forEach(node => node.removeAttribute("tabindex"));
  const caption = clone.dataset.figureCaption;
  if (caption) {
    clone.removeAttribute("class");
    clone.removeAttribute("style");
    clone.setAttribute("font-family", WEBSITE_FONT_FAMILY);
    const ns = "http://www.w3.org/2000/svg";
    const lines: string[] = [];
    // Wrap at clause boundaries first, keeping short labels with their values.
    const maxChars = Math.max(1, Math.floor(width / 7));
    for (const part of caption.split(" · ")) {
      const last = lines.at(-1);
      if (last && last.length + part.length + 3 <= maxChars) {
        lines[lines.length - 1] += " · " + part;
        continue;
      }
      let line = "";
      for (const word of part.split(/\s+/)) {
        if (line && line.length + word.length + 1 > maxChars) {
          lines.push(line);
          line = "";
        }
        line += (line ? " " : "") + word;
      }
      lines.push(line);
    }
    const header = 18 * lines.length + 22;
    const padding = 12;
    const output = document.createElementNS(ns, "svg");
    const finalWidth = width + padding * 2;
    const finalHeight = height + header + padding;
    output.setAttribute("width", String(finalWidth));
    output.setAttribute("height", String(finalHeight));
    output.setAttribute("viewBox", `0 0 ${finalWidth} ${finalHeight}`);
    output.setAttribute("font-family", WEBSITE_FONT_FAMILY);
    const title = document.createElementNS(ns, "title");
    title.textContent = caption;
    const background = document.createElementNS(ns, "rect");
    background.setAttribute("width", "100%");
    background.setAttribute("height", "100%");
    background.setAttribute("fill", "white");
    output.append(title, background);
    lines.forEach((line, i) => {
      const text = document.createElementNS(ns, "text");
      text.setAttribute("x", String(padding));
      text.setAttribute("y", String(21 + i * 18));
      text.setAttribute("font-size", "12");
      text.setAttribute("font-weight", "700");
      text.setAttribute("fill", "#1e3040");
      text.textContent = line;
      output.append(text);
    });
    const rule = document.createElementNS(ns, "path");
    rule.setAttribute("d", `M${padding} ${header - 9}h${width}`);
    rule.setAttribute("stroke", "#bdcbd4");
    clone.setAttribute("x", String(padding));
    clone.setAttribute("y", String(header));
    output.append(rule, clone);
    return { markup: new XMLSerializer().serializeToString(output), width: finalWidth, height: finalHeight };
  }
  return { markup: new XMLSerializer().serializeToString(clone), width, height };
}

export function downloadSvg(svg: SVGSVGElement, filename: string, emit: FileSink = downloadBlob) {
  const { markup } = serializedSvg(svg);
  emit(
    new Blob([markup], { type: "image/svg+xml;charset=utf-8" }),
    filename,
  );
}

export async function downloadSvgPng(
  svg: SVGSVGElement,
  filename: string,
  scale = 3,
  emit: FileSink = downloadBlob,
) {
  const { markup, width, height } = serializedSvg(svg);
  const sourceUrl = URL.createObjectURL(
    new Blob([markup], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The image could not be rendered."));
      image.src = sourceUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The image could not be prepared.");
    context.scale(scale, scale);
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) =>
          result ? resolve(result) : reject(new Error("PNG export failed.")),
        "image/png",
      );
    });
    emit(blob, filename);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
