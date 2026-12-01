import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, Link, useNavigate, useLocation } from "react-router-dom";
import slugify from "../utils/slugify";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import MapView from "../components/MapView";
import PopularCard from "../components/PopularCard";
import LoadingIndicator from "../components/LoadingIndicator";
import "../styles/pages/Detail.css";
import {
  getPatrimonioById,
  getPatrimonios,
} from "../services/patrimonioService";
import { getMunicipios } from "../services/municipioService";
import { API_HOST } from "../services/apiConfig.js";
import {
  getCategoryClass,
  getCategoryLabel,
  normalizeCategoryKey,
} from "../utils/categoryUtils";
import { getSubcategoryLabel } from "../utils/subcategoryUtils";
import DOMPurify from "dompurify";
import androidLogo from "../Icons/logotipo-de-android.png";
import appleLogo from "../Icons/logotipo-de-apple.png";
import licenseLogo from "../Icons/licencia.png";
import {
  isAllowedReferenceUrl,
  normalizeReferencias,
} from "../utils/referencias";

const RESULTADOS_POR_CARGA = 20;

const ETIQUETAS_IDIOMAS_INDIGENAS = {
  Mayo: "Yoreme",
  Yaqui: "Yoeme",
  Seri: "Comcáac",
  "Pápago": "Tohono O'odham",
  "Guarijío": "Makurawe",
  Pima: "O'ob",
  "Cucapá": "Kuapak",
  "Kikapú": "Kikapú",
};

const parseAutores = (value) => {
  let autores = value;
  if (typeof autores === "string") {
    const storedValue = autores;
    try {
      autores = JSON.parse(autores);
    } catch {
      return storedValue.trim() ? [storedValue] : [];
    }
    if (!Array.isArray(autores)) {
      return storedValue.trim() ? [storedValue] : [];
    }
  }

  if (autores == null) return [];
  if (!Array.isArray(autores)) {
    throw new Error("La lista de colaboradores tiene un formato no válido.");
  }

  return autores
    .map((autor) => {
      if (typeof autor === "string") return autor.trim() ? autor : null;
      if (
        !autor ||
        typeof autor !== "object" ||
        Array.isArray(autor) ||
        typeof autor.nombre !== "string" ||
        typeof autor.apellido !== "string" ||
        Object.keys(autor).some(
          (key) => key !== "nombre" && key !== "apellido",
        )
      ) {
        throw new Error("Un colaborador tiene un formato no válido.");
      }

      const nombre = autor.nombre.replace(/\s+/g, " ").trim();
      const apellido = autor.apellido.replace(/\s+/g, " ").trim();
      if (!nombre || !apellido) {
        throw new Error("Un colaborador requiere nombre(s) y apellido(s).");
      }
      return { nombre, apellido };
    })
    .filter(Boolean);
};

const normalizeAutores = (value) =>
  parseAutores(value).map((autor) =>
    typeof autor === "string"
      ? autor
      : `${autor.nombre} ${autor.apellido}`,
  );

const formatNombreIniciales = (nombre) =>
  nombre
    .trim()
    .split(/\s+/)
    .map((parte) =>
      parte
        .split("-")
        .filter(Boolean)
        .map((nombreParte) => {
          const nombreSinPuntos = nombreParte.replace(/\.+$/g, "");
          return nombreSinPuntos
            ? `${Array.from(nombreSinPuntos)[0].toLocaleUpperCase("es")}.`
            : "";
        })
        .filter(Boolean)
        .join("-"),
    )
    .join(" ");

const formatAutoresAPA = (autores) => {
  const formateados = autores.map(
    ({ apellido, nombre }) =>
      `${apellido}, ${formatNombreIniciales(nombre)}`,
  );

  if (formateados.length === 0) return "";
  if (formateados.length <= 20) {
    if (formateados.length === 1) return formateados[0];
    return `${formateados.slice(0, -1).join(", ")}, & ${formateados.at(-1)}`;
  }

  return `${formateados.slice(0, 19).join(", ")}, …, ${formateados.at(-1)}`;
};

const buildImageUrl = (value) => {
  if (!value) return null;
  if (typeof value !== "string") return null;
  return value.startsWith("http") ? value : `${API_HOST}${value}`;
};

// ---------- ESTA FUNCIÓN SE MANTIENE EXCLUSIVAMENTE PARA EL PDF ----------
const sanitizeDescriptionHtml = (html) => {
  if (!html) return "";
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, "text/html");

  const allowedTags = new Set([
    "B",
    "STRONG",
    "I",
    "EM",
    "BR",
    "UL",
    "OL",
    "LI",
    "FONT",
    "SPAN",
    "BLOCKQUOTE",
    "CITE",
    "IMG",
    "FIGURE",
    "FIGCAPTION",
    "TABLE",
    "THEAD",
    "TBODY",
    "TR",
    "TD",
    "TH",
    "CAPTION",
    "U",
    "DIV",
    "P",
    "S",
    "STRIKE",
    "DEL",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
  ]);

  const allowedCssProps = [
    "color",
    "background-color",
    "font-weight",
    "font-style",
    "text-decoration",
    "text-align",
    "width",
    "max-width",
    "min-width",
    "height",
    "border",
    "border-collapse",
    "border-spacing",
    "padding",
    "margin",
    "display",
  ];

  const cleanNode = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent);
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return null;
    }

    const fragment = document.createDocumentFragment();
    node.childNodes.forEach((child) => {
      const cleanedChild = cleanNode(child);
      if (cleanedChild) fragment.appendChild(cleanedChild);
    });

    const tag = node.tagName.toUpperCase();
    if (allowedTags.has(tag)) {
      const el = document.createElement(tag);

      if (node.hasAttribute("style")) {
        const style = node.getAttribute("style");
        const rules = style
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean);
        const filtered = rules.filter((rule) => {
          const [prop] = rule.split(":").map((s) => s.trim());
          return allowedCssProps.includes(prop.toLowerCase());
        });
        if (filtered.length > 0) {
          el.setAttribute("style", filtered.join("; "));
        }
      }

      if (node.hasAttribute("class")) {
        el.setAttribute("class", node.getAttribute("class"));
      }

      [
        "width",
        "height",
        "src",
        "alt",
        "colspan",
        "rowspan",
        "border",
        "cellpadding",
        "cellspacing",
      ].forEach((attr) => {
        if (node.hasAttribute(attr)) {
          el.setAttribute(attr, node.getAttribute(attr));
        }
      });

      if (tag === "FONT" && node.hasAttribute("color")) {
        el.setAttribute("color", node.getAttribute("color"));
      }

      el.appendChild(fragment);
      return el;
    }

    return fragment;
  };

  const wrapper = document.createElement("div");
  const source = doc.body.firstChild;
  if (source) {
    source.childNodes.forEach((child) => {
      const cleanedChild = cleanNode(child);
      if (cleanedChild) wrapper.appendChild(cleanedChild);
    });
  }

  let cleanedHtml = wrapper.innerHTML;
  cleanedHtml = cleanedHtml.replace(/<(p|div)><\/\1>/g, "");

  cleanedHtml = cleanedHtml
    .replace(/&nbsp;/g, " ")
    .replace(/\s+<\/(strong|b|i|em|u|s|strike|del|span|font)>/gi, "</$1>")
    .replace(
      /<\/(strong|b|i|em|u|s|strike|del|span|font)>\s*([^\s<.,;:!?\)])/gi,
      "</$1> $2",
    )
    .replace(/ {2,}/g, " ");

  return cleanedHtml.trim();
};

// ---------- FUNCIÓN PARA LIMPIAR HTML EN LA VISTA WEB ----------
const cleanWebDescriptionHtml = (html) => {
  if (!html) return "";
  
  let cleanedHtml = html
    .replace(/&nbsp;/g, " ")
    .replace(/\s+<\/(strong|b|i|em|u|s|strike|del|span|font)>/gi, "</$1>")
    .replace(
      /<\/(strong|b|i|em|u|s|strike|del|span|font)>\s*([^\s<.,;:!?\)])/gi,
      "</$1> $2",
    )
    .replace(/ {2,}/g, " ");

  return cleanedHtml.trim();
};

const sanitizeWebDescription = (html) =>
  cleanWebDescriptionHtml(
    DOMPurify.sanitize(html || "", {
      ADD_TAGS: [
        "blockquote",
        "cite",
        "font",
        "figure",
        "figcaption",
        "table",
        "thead",
        "tbody",
        "tr",
        "td",
        "th",
        "caption",
      ],
      ADD_ATTR: [
        "style",
        "class",
        "color",
        "width",
        "height",
        "align",
        "border",
        "cellpadding",
        "cellspacing",
        "colspan",
        "rowspan",
        "src",
        "alt",
      ],
      FORBID_TAGS: ["script", "style", "iframe"],
    }),
  );

const descriptionHasContent = (html) => {
  const template = document.createElement("template");
  template.innerHTML = html;

  const hasText = template.content.textContent
    .replace(/\u00a0/g, " ")
    .trim().length > 0;
  const hasImage = Array.from(template.content.querySelectorAll("img")).some(
    (image) => image.getAttribute("src")?.trim(),
  );

  return hasText || hasImage;
};

const createDescriptionPreview = (html) => {
  const template = document.createElement("template");
  template.innerHTML = html;

  const blockTags = new Set([
    "BLOCKQUOTE",
    "FIGURE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "HR",
    "IMG",
    "OL",
    "P",
    "PRE",
    "TABLE",
    "UL",
  ]);

  const containsBlock = (element) =>
    Array.from(element.children).some(
      (child) =>
        blockTags.has(child.tagName) ||
        (child.tagName === "DIV" && containsBlock(child)),
    );

  const blocks = [];
  const collectBlocks = (parent) => {
    Array.from(parent.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        if (node.textContent.trim()) blocks.push(node);
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.tagName === "DIV" && containsBlock(node)) {
        collectBlocks(node);
      } else {
        blocks.push(node);
      }
    });
  };

  collectBlocks(template.content);

  let hasMore = false;
  blocks.forEach((block, index) => {
    let displayBlock = block;
    if (block.nodeType === Node.TEXT_NODE) {
      displayBlock = document.createElement("span");
      displayBlock.textContent = block.textContent;
      block.replaceWith(displayBlock);
    }

    if (index >= 3) {
      displayBlock.style.setProperty("display", "none", "important");
      hasMore = true;
      return;
    }

    const hasComplexContent =
      displayBlock.nodeType === Node.ELEMENT_NODE &&
      displayBlock.querySelector("img, table, ul, ol, figure");
    if (index === 0 && !hasComplexContent && displayBlock.textContent.trim().length > 420) {
      displayBlock.style.setProperty("display", "-webkit-box", "important");
      displayBlock.style.setProperty("-webkit-box-orient", "vertical");
      displayBlock.style.setProperty("-webkit-line-clamp", "4");
      displayBlock.style.setProperty("overflow", "hidden", "important");
      hasMore = true;
    }
  });

  return { html: template.innerHTML, hasMore };
};

const displayCategoryLabel = (categoria) => getCategoryLabel(categoria);

const getLocalidadName = (localidad) => {
  const name =
    typeof localidad === "string" ? localidad.trim() : localidad?.nombre?.trim() || "";
  return ["null", "undefined"].includes(name.toLowerCase()) ? "" : name;
};

const getMunicipioName = (item, municipios = []) => {
  const relation = item?.municipio;
  const relationName =
    typeof relation === "string"
      ? relation
      : relation?.nombre || relation?.nombre_corto;
  const name = relationName || item?.municipioNombre || item?.municipio_nombre;
  if (typeof name === "string" && name.trim()) return name.trim();

  const municipioId = item?.municipioId ?? relation?.id;
  return (
    municipios.find((municipio) => String(municipio.id) === String(municipioId))
      ?.nombre?.trim() || ""
  );
};

const buildCanonicalPatrimonioPath = (item, municipioNombre, routeBase = "") => {
  const encodeSegment = (value) =>
    encodeURIComponent(slugify(value) || value.trim());
  const localidadNombre = getLocalidadName(item.localidad);

  return `/${[
    routeBase,
    encodeSegment(municipioNombre),
    localidadNombre && encodeSegment(localidadNombre),
    encodeSegment(item.nombre),
  ]
    .filter(Boolean)
    .join("/")}`;
};

const normalizeImage = (image) => {
  if (!image) return null;
  if (typeof image === "string") return buildImageUrl(image);

  if (typeof image === "object") {
    return (
      buildImageUrl(image.url) ||
      buildImageUrl(image.imagen_url) ||
      buildImageUrl(image.path) ||
      buildImageUrl(image.src)
    );
  }

  return null;
};

const toPopularCardItem = (item) => ({
  ...item,
  imagen:
    normalizeImage(item.imagen_url || item.imagen || item.portada) ||
    "https://placehold.co/600x400?text=Sin+imagen",
});

const buildImageList = (item) => {
  const list = [];
  const main = normalizeImage(item.imagen_url || item.imagen || item.portada);
  if (main) list.push(main);

  const gallery = item.galeria || item.galeria_actual || item.imagenes || [];
  if (Array.isArray(gallery)) {
    gallery.forEach((entry) => {
      const url = normalizeImage(entry);
      if (url && !list.includes(url)) list.push(url);
    });
  }

  if (list.length === 0) {
    list.push("https://placehold.co/600x400?text=Sin+imagen");
  }

  return list;
};

const parseUbicaciones = (ubicaciones) => {
  if (!ubicaciones) return [];
  if (typeof ubicaciones === "string") {
    try {
      const parsed = JSON.parse(ubicaciones);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(ubicaciones) ? ubicaciones : [];
};

const normalizeLocation = (ubi) => ({
  ...ubi,
  lat: ubi.latitud ?? ubi.lat ?? null,
  lng: ubi.longitud ?? ubi.lng ?? null,
  nombre_punto: ubi.nombre_punto || ubi.nombre || ubi.label || "",
  municipio: ubi.municipio || ubi.municipioId || "",
});

const buildLocationList = (item) => {
  const rawLocations = parseUbicaciones(item.ubicaciones);
  const locations = rawLocations
    .map(normalizeLocation)
    .filter((loc) => loc.lat != null && loc.lng != null);

  if (locations.length > 0) {
    return locations;
  }

  const lat = item.latitud ?? item.lat ?? null;
  const lng = item.longitud ?? item.lng ?? null;
  if (lat != null && lng != null) {
    return [
      {
        lat,
        lng,
        nombre_punto: item.nombre || "Ubicación",
        municipio: item.municipio || item.municipioId || "",
      },
    ];
  }

  return [];
};

const normalizePatrimonioData = (item) => {
  const ubicaciones = buildLocationList(item);

  return {
    ...item,
    ubicaciones,
    lat: ubicaciones[0]?.lat ?? item.latitud ?? item.lat ?? null,
    lng: ubicaciones[0]?.lng ?? item.longitud ?? item.lng ?? null,
    imagen:
      normalizeImage(item.imagen_url || item.imagen || item.portada) ||
      "https://placehold.co/600x400?text=Sin+imagen",
    tags: Array.isArray(item.tags) ? item.tags : item.tags ? [item.tags] : [],
    galeria: Array.isArray(item.galeria)
      ? item.galeria
      : Array.isArray(item.galeria_actual)
        ? item.galeria_actual
        : Array.isArray(item.imagenes)
          ? item.imagenes
          : [],
    links: Array.isArray(item.links) ? item.links : [],
  };
};

// Función para convertir imagen URL a base64
const urlToBase64 = async (url) => {
  try {
    if (!url) return null;
    if (url.startsWith("data:")) return url;

    let fullUrl = url;
    if (!url.startsWith("http")) {
      fullUrl = `${API_HOST}${url.startsWith("/") ? "" : "/"}${url}`;
    }
    const response = await fetch(fullUrl);
    if (!response.ok) throw new Error("Network response was not ok");
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error("Error converting image to base64:", error);
    return null;
  }
};

const downloadPatrimonioPDF = async (
  item,
  municipioNombre,
  images,
  descriptionHtml,
  descriptionLanguage,
) => {
  if (!descriptionHasContent(sanitizeWebDescription(descriptionHtml))) {
    alert(
      `No hay una descripción disponible en ${descriptionLanguage}. No se generó el PDF.`,
    );
    return;
  }

  try {
    const doc = new jsPDF("p", "mm", "a4");
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 15;
    const pageHeight = doc.internal.pageSize.getHeight();
    const sourceURL = `${window.location.origin}${buildCanonicalPatrimonioPath(
      item,
      municipioNombre,
    )}`;
    const footerY = pageHeight - 10;
    const sourceLineHeight = 3.5;
    doc.setFontSize(7);
    const sourceURLLines = doc.splitTextToSize(
      sourceURL,
      pageWidth - margin * 2,
    );
    const sourceStartY =
      footerY - 4 - (sourceURLLines.length - 1) * sourceLineHeight;
    const licenseBandHeight = 10;
    const footerDividerY = sourceStartY - 4 - licenseBandHeight;
    const contentBottom = footerDividerY - 2;
    let currentY = 20;

    const drawLine = (y) => {
      doc.setDrawColor(220, 220, 220);
      doc.line(margin, y, pageWidth - margin, y);
    };

    const ensurePageSpace = (height) => {
      if (currentY + height > contentBottom) {
        doc.addPage();
        currentY = margin;
      }
    };

    const PDF_FONT_FAMILY = "helvetica";

    const getFontStyle = (style = {}) => {
      if (style.bold && style.italic) return "bolditalic";
      if (style.bold) return "bold";
      if (style.italic) return "italic";
      return "normal";
    };

    const setDocFont = (style = {}) => {
      doc.setFont(PDF_FONT_FAMILY, getFontStyle(style));
    };

    const getStyledTextWidth = (text, style = {}) => {
      setDocFont(style);
      return doc.getTextWidth(String(text));
    };

    const splitIntoBlocks = (html) => {
      const sanitized = sanitizeDescriptionHtml(html);
      const parser = new DOMParser();
      const doc = parser.parseFromString(
        `<div>${sanitized}</div>`,
        "text/html",
      );
      const root = doc.body.firstChild;
      if (!root) return [];

      const blocks = [];

      const processNode = (node, currentBlock = null, inheritedStyles = {}) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.textContent;
          if (!text || text.trim() === "") return;

          let block = currentBlock;
          if (!block) {
            block = {
              type: "paragraph",
              align: inheritedStyles.align || "left",
              segments: [],
            };
            blocks.push(block);
          }

          const segment = {
            text: text,
            style: { ...inheritedStyles },
            color: inheritedStyles.color || null,
          };

          if (block.type === "list") {
            const lastItem =
              block.items && block.items.length > 0
                ? block.items[block.items.length - 1]
                : null;
            if (lastItem) lastItem.segments.push(segment);
          } else {
            block.segments.push(segment);
          }
          return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.tagName.toUpperCase();
        const nodeStyles = combineStyles(inheritedStyles, node);

        if (tag === "BR") {
          let block = currentBlock || blocks[blocks.length - 1];
          if (block && block.type === "paragraph") {
            block.segments.push({ br: true });
          } else {
            blocks.push({
              type: "paragraph",
              align: nodeStyles.align || inheritedStyles.align || "left",
              segments: [{ br: true }],
            });
          }
          return;
        }

        if (tag === "FIGURE") {
          let imageBlock = null;
          let captionText = "";

          Array.from(node.childNodes).forEach((child) => {
            if (child.nodeType !== Node.ELEMENT_NODE) return;
            const childTag = child.tagName.toUpperCase();
            if (childTag === "IMG") {
              const src = child.getAttribute("src") || "";
              if (src) {
                const { widthPercent, widthPx } = parseImageSize(child);
                imageBlock = {
                  type: "image",
                  src,
                  align:
                    combineStyles(nodeStyles, child).align ||
                    nodeStyles.align ||
                    "center",
                  alt: child.getAttribute("alt") || "",
                  caption: "",
                  widthPercent,
                  widthPx,
                  height: child.getAttribute("height"),
                };
              }
            } else if (childTag === "FIGCAPTION") {
              captionText = child.textContent?.trim() || "";
            }
          });

          if (imageBlock) {
            imageBlock.caption = captionText;
            blocks.push(imageBlock);
          }
          return;
        }

        if (tag === "IMG") {
          const src = node.getAttribute("src") || "";
          if (src) {
            const { widthPercent, widthPx } = parseImageSize(node);
            blocks.push({
              type: "image",
              src,
              align: nodeStyles.align || inheritedStyles.align || "center",
              alt: node.getAttribute("alt") || "",
              caption: "",
              widthPercent,
              widthPx,
              height: node.getAttribute("height"),
            });
          }
          return;
        }

        if (tag === "TABLE") {
          const rows = [];
          let hasHeader = false;

          Array.from(node.querySelectorAll("tr")).forEach((tr) => {
            const rowCells = [];
            Array.from(tr.children).forEach((cell) => {
              const cellTag = cell.tagName.toUpperCase();
              if (cellTag === "TH" || cellTag === "TD") {
                const cellText = cell.textContent?.trim() || "";
                rowCells.push(cellText);
                if (cellTag === "TH") hasHeader = true;
              }
            });
            if (rowCells.length > 0) rows.push(rowCells);
          });

          if (rows.length > 0) {
            blocks.push({ type: "table", rows, hasHeader });
          }
          return;
        }

        if (["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6"].includes(tag)) {
          const pBlock = {
            type: "paragraph",
            align: nodeStyles.align || inheritedStyles.align || "left",
            segments: [],
          };
          blocks.push(pBlock);

          Array.from(node.childNodes).forEach((child) =>
            processNode(child, pBlock, nodeStyles),
          );
          return;
        }

        if (tag === "BLOCKQUOTE") {
          const quoteBlock = {
            type: "blockquote",
            align: nodeStyles.align || inheritedStyles.align || "left",
            segments: [],
          };
          blocks.push(quoteBlock);
          Array.from(node.childNodes).forEach((child) =>
            processNode(child, quoteBlock, nodeStyles),
          );
          return;
        }

        if (tag === "UL" || tag === "OL") {
          const listBlock = { type: "list", ordered: tag === "OL", items: [] };
          blocks.push(listBlock);
          Array.from(node.childNodes).forEach((child) => {
            if (
              child.nodeType === Node.ELEMENT_NODE &&
              child.tagName.toUpperCase() === "LI"
            ) {
              const itemStyles = combineStyles(nodeStyles, child);
              const item = {
                align: itemStyles.align || "left",
                segments: [],
              };
              listBlock.items.push(item);
              Array.from(child.childNodes).forEach((subChild) =>
                processNode(subChild, listBlock, itemStyles),
              );
            }
          });
          return;
        }

        Array.from(node.childNodes).forEach((child) =>
          processNode(child, currentBlock, nodeStyles),
        );
      };

      Array.from(root.childNodes).forEach((child) => processNode(child, null));

      return blocks.filter((block) => {
        if (block.type === "paragraph" || block.type === "blockquote") {
          return block.segments && block.segments.length > 0;
        }
        if (block.type === "list") {
          return block.items && block.items.length > 0;
        }
        return true;
      });
    };

    const splitWords = (segments) => {
      const tokens = [];
      segments.forEach((seg) => {
        if (seg.br) {
          tokens.push({ br: true });
          return;
        }
        if (!seg.text) return;
        const parts = seg.text.split(/(\s+)/);
        parts.forEach((part) => {
          if (!part) return;
          tokens.push({
            text: part,
            style: seg.style,
            color: seg.color || null,
            whitespace: /^\s+$/.test(part),
          });
        });
      });
      return tokens;
    };

    const combineStyles = (parentStyles = {}, node) => {
      const styles = { ...parentStyles };
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return styles;

      const tag = node.tagName ? node.tagName.toUpperCase() : "";

      // 1. Clases de Quill / editores WYSIWYG
      if (node.classList) {
        if (node.classList.contains("ql-align-center")) styles.align = "center";
        if (node.classList.contains("ql-align-right")) styles.align = "right";
        if (node.classList.contains("ql-align-justify"))
          styles.align = "justify";
      }

      // 2. Estilos inline
      if (node.getAttribute && node.getAttribute("style")) {
        const styleAttr = node.getAttribute("style").toLowerCase();
        if (
          styleAttr.includes("text-align: center") ||
          styleAttr.includes("text-align:center")
        ) {
          styles.align = "center";
        } else if (
          styleAttr.includes("text-align: right") ||
          styleAttr.includes("text-align:right")
        ) {
          styles.align = "right";
        } else if (
          styleAttr.includes("text-align: justify") ||
          styleAttr.includes("text-align:justify")
        ) {
          styles.align = "justify";
        } else if (
          styleAttr.includes("text-align: left") ||
          styleAttr.includes("text-align:left")
        ) {
          styles.align = "left";
        }

        if (
          styleAttr.includes("text-decoration: underline") ||
          styleAttr.includes("text-decoration:underline")
        ) {
          styles.underline = true;
        }
        if (
          styleAttr.includes("text-decoration: line-through") ||
          styleAttr.includes("text-decoration:line-through")
        ) {
          styles.strikethrough = true;
        }
        if (
          styleAttr.includes("float: right") ||
          styleAttr.includes("float:right")
        ) {
          styles.align = "right";
        }
        if (
          styleAttr.includes("float: left") ||
          styleAttr.includes("float:left")
        ) {
          styles.align = "left";
        }
        if (
          styleAttr.includes("font-style: italic") ||
          styleAttr.includes("font-style:italic")
        ) {
          styles.italic = true;
        }
        if (
          styleAttr.includes("font-weight: bold") ||
          styleAttr.includes("font-weight:bold") ||
          /font-weight\s*:\s*(?:[7-9]00|bold)/.test(styleAttr)
        ) {
          styles.bold = true;
        }

        const colorMatch = styleAttr.match(/(?:^|;)\s*color\s*:\s*([^;]+)/);
        if (colorMatch) {
          styles.color = colorMatch[1].trim();
        }
      }

      // 3. Atributo HTML align
      if (node.getAttribute && node.getAttribute("align")) {
        const alignAttr = node.getAttribute("align").toLowerCase();
        if (["center", "right", "justify", "left"].includes(alignAttr)) {
          styles.align = alignAttr;
        }
      }

      // Estilos de formato HTML
      if (tag === "B" || tag === "STRONG") styles.bold = true;
      if (tag === "I" || tag === "EM") styles.italic = true;
      if (tag === "U") styles.underline = true;
      if (tag === "S" || tag === "STRIKE" || tag === "DEL")
        styles.strikethrough = true;
      if (tag === "FONT" && node.getAttribute("color")) {
        styles.color = node.getAttribute("color");
      }

      return styles;
    };

    const parseImageSize = (node) => {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) {
        return { widthPercent: null, widthPx: null };
      }
      const widthAttr = node.getAttribute("width") || "";
      const styleAttr = node.getAttribute("style") || "";
      let widthPercent = null;
      let widthPx = null;

      const rawPercent = widthAttr.match(/^\s*(\d+(?:\.\d+)?)\s*%\s*$/);
      if (rawPercent) {
        widthPercent = parseFloat(rawPercent[1]);
      } else if (/^\s*(\d+(?:\.\d+)?)px\s*$/i.test(widthAttr)) {
        widthPx = parseFloat(widthAttr);
      }

      if (widthPercent == null && styleAttr) {
        const styleWidth = styleAttr.match(/width\s*:\s*(\d+(?:\.\d+)?)(%)?/i);
        if (styleWidth) {
          if (styleWidth[2] === "%") {
            widthPercent = parseFloat(styleWidth[1]);
          } else {
            widthPx = parseFloat(styleWidth[1]);
          }
        }
      }

      return { widthPercent, widthPx };
    };

    const splitLongWord = (word, maxWidth) => {
      const chunks = [];
      let current = "";
      for (const char of word.text) {
        const test = current + char;
        if (
          getStyledTextWidth(test, word.style) <= maxWidth ||
          current === ""
        ) {
          current = test;
        } else {
          chunks.push({ text: current, style: word.style, color: word.color });
          current = char;
        }
      }
      if (current)
        chunks.push({ text: current, style: word.style, color: word.color });
      return chunks;
    };

    const buildLines = (segments, maxWidth) => {
      const tokens = splitWords(segments);
      const lines = [];
      let currentLine = [];
      let currentWidth = 0;

      const pushLine = () => {
        lines.push(currentLine);
        currentLine = [];
        currentWidth = 0;
      };

      const addTokenToLine = (token, tokenWidth) => {
        currentLine.push(token);
        currentWidth += tokenWidth;
      };

      const addWhitespaceToken = (token) => {
        if (currentLine.length === 0) return;
        const tokenWidth = getStyledTextWidth(token.text, token.style);
        if (currentWidth + tokenWidth <= maxWidth) {
          addTokenToLine(token, tokenWidth);
        }
      };

      const addWordToken = (token) => {
        const tokenWidth = getStyledTextWidth(token.text, token.style);
        if (currentLine.length === 0) {
          if (tokenWidth <= maxWidth) {
            addTokenToLine(token, tokenWidth);
          } else {
            const chunks = splitLongWord(token, maxWidth);
            chunks.forEach((chunk, index) => {
              if (index > 0) pushLine();
              const chunkWidth = getStyledTextWidth(chunk.text, chunk.style);
              addTokenToLine(chunk, chunkWidth);
            });
          }
          return;
        }

        if (currentWidth + tokenWidth <= maxWidth) {
          addTokenToLine(token, tokenWidth);
          return;
        }

        pushLine();
        if (tokenWidth <= maxWidth) {
          addTokenToLine(token, tokenWidth);
        } else {
          const chunks = splitLongWord(token, maxWidth);
          chunks.forEach((chunk, index) => {
            if (index > 0) pushLine();
            const chunkWidth = getStyledTextWidth(chunk.text, chunk.style);
            addTokenToLine(chunk, chunkWidth);
          });
        }
      };

      tokens.forEach((token) => {
        if (token.br) {
          pushLine();
          return;
        }
        if (token.whitespace) {
          addWhitespaceToken(token);
        } else {
          addWordToken(token);
        }
      });

      if (currentLine.length) pushLine();
      if (lines.length === 0) lines.push([]);
      return lines;
    };

    const renderLine = (
      lineWords,
      x,
      y,
      maxWidth,
      align = "left",
      isLastLine = false,
    ) => {
      if (!lineWords || lineWords.length === 0) return;

      doc.setFontSize(10);

      let totalLineWidth = 0;
      lineWords.forEach((word) => {
        setDocFont(word.style);
        doc.setFontSize(10);
        totalLineWidth += getStyledTextWidth(word.text, word.style);
      });

      let currentX = x;
      const cleanAlign = String(align || "left")
        .toLowerCase()
        .trim();

      const justifyGapIndexes = [];
      let hasWordBefore = false;
      for (let index = 0; index < lineWords.length; index += 1) {
        const word = lineWords[index];
        if (!word.whitespace) {
          hasWordBefore = true;
          continue;
        }
        if (!hasWordBefore) continue;

        let nextWordIndex = index + 1;
        while (
          nextWordIndex < lineWords.length &&
          lineWords[nextWordIndex].whitespace
        ) {
          nextWordIndex += 1;
        }
        if (nextWordIndex < lineWords.length) {
          justifyGapIndexes.push(nextWordIndex - 1);
          index = nextWordIndex - 1;
        }
      }

      const wordCount = lineWords.filter(
        (word) => !word.whitespace && word.text?.trim(),
      ).length;
      const shouldJustify =
        cleanAlign === "justify" &&
        !isLastLine &&
        wordCount > 1 &&
        justifyGapIndexes.length > 0;
      const extraSpacePerGap = shouldJustify
        ? Math.max(0, (maxWidth - totalLineWidth) / justifyGapIndexes.length)
        : 0;
      const justifyGapIndexSet = new Set(justifyGapIndexes);

      if (cleanAlign === "center") {
        currentX = x + Math.max(0, (maxWidth - totalLineWidth) / 2);
      } else if (cleanAlign === "right") {
        currentX = x + Math.max(0, maxWidth - totalLineWidth);
      }

      lineWords.forEach((word, index) => {
        setDocFont(word.style);
        doc.setFontSize(10);

        if (word.color) {
          doc.setTextColor(word.color);
          doc.setDrawColor(word.color);
        } else {
          doc.setTextColor(0, 0, 0);
          doc.setDrawColor(0, 0, 0);
        }

        const text = word.text;
        const textWidth = getStyledTextWidth(text, word.style);
        doc.text(text, currentX, y);

        if (word.style && word.style.underline) {
          doc.setLineWidth(0.2);
          doc.line(currentX, y + 0.8, currentX + textWidth, y + 0.8);
        }

        if (word.style && word.style.strikethrough) {
          doc.setLineWidth(0.2);
          doc.line(currentX, y - 1.2, currentX + textWidth, y - 1.2);
        }

        currentX += textWidth;
        if (shouldJustify && justifyGapIndexSet.has(index)) {
          currentX += extraSpacePerGap;
        }
      });
    };

    const renderDescriptionBlocks = async (
      html,
      x,
      y,
      maxWidth,
      lineHeight,
    ) => {
      const ensureLocalPageSpace = (height, currentY) => {
        if (currentY + height > contentBottom) {
          doc.addPage();
          currentY = margin;
        }
        return currentY;
      };

      const blocks = splitIntoBlocks(html);
      if (blocks.length === 0) return y;

      const blockSpacing = 3;

      for (const block of blocks) {
        if (block.type === "paragraph") {
          const align =
            block.align ||
            block.segments?.find((s) => s.style?.align)?.style?.align ||
            "left";
          const lines = buildLines(block.segments, maxWidth);

          lines.forEach((line, lineIndex) => {
            y = ensureLocalPageSpace(lineHeight, y);
            renderLine(
              line,
              x,
              y,
              maxWidth,
              align,
              lineIndex === lines.length - 1,
            );
            y += lineHeight;
          });
          y += blockSpacing;
        } else if (block.type === "blockquote") {
          const quoteIndent = 10;
          const borderX = x + 5;
          const textX = x + quoteIndent + 5;
          const quoteWidth = maxWidth - quoteIndent - 5;

          const align =
            block.align ||
            block.segments?.find((s) => s.style?.align)?.style?.align ||
            "left";
          const lines = buildLines(block.segments, quoteWidth);
          let totalHeight = lines.length * lineHeight;
          y = ensureLocalPageSpace(totalHeight + 2, y);

          doc.setDrawColor(200, 200, 200);
          doc.line(borderX, y, borderX, y + totalHeight);

          lines.forEach((line, lineIndex) => {
            y = ensureLocalPageSpace(lineHeight, y);
            renderLine(
              line,
              textX,
              y,
              quoteWidth,
              align,
              lineIndex === lines.length - 1,
            );
            y += lineHeight;
          });
          y += blockSpacing;
        } else if (block.type === "list") {
          const listIndent = 8;
          const bulletX = x + 2;
          const textX = x + listIndent + 2;
          const listWidth = maxWidth - listIndent - 2;

          block.items.forEach((item, index) => {
            const align =
              item.align ||
              item.segments?.find((s) => s.style?.align)?.style?.align ||
              "left";
            const lines = buildLines(item.segments, listWidth);
            if (lines.length === 0) return;

            let itemHeight = lines.length * lineHeight;
            y = ensureLocalPageSpace(itemHeight + 2, y);

            setDocFont({ bold: false, italic: false });
            doc.setFontSize(10);
            doc.setTextColor(0, 0, 0);
            const bullet = block.ordered ? `${index + 1}.` : "•";
            doc.text(bullet, bulletX, y);

            lines.forEach((line, lineIndex) => {
              renderLine(
                line,
                textX,
                y,
                listWidth,
                align,
                lineIndex === lines.length - 1,
              );
              y += lineHeight;
            });

            y += 1;
          });
          y += blockSpacing;
             } else if (block.type === "table") {
          const rows = block.rows || [];
          if (rows.length > 0) {
            
            // CORRECCIÓN 1: Espacio superior. Restamos el blockSpacing para que quede exactamente 1 renglón (lineHeight).
            const startY = y + blockSpacing - lineHeight; 
            
            const header = block.hasHeader ? [rows[0]] : [];
            const body = block.hasHeader ? rows.slice(1) : rows;

            autoTable(doc, {
              startY: startY, 
              head: header,
              body,
              theme: "grid",
              styles: {
                fontSize: 9,
                cellPadding: 3,
                overflow: "linebreak",
                valign: "middle",
                textColor: [0, 0, 0], // CORRECCIÓN 2: Se fuerza el color negro en el cuerpo
              },
              headStyles: {
                fillColor: [240, 240, 240],
                textColor: [0, 0, 0], // CORRECCIÓN 3: Se fuerza el color negro en el encabezado
                halign: "center",
              },
              tableLineColor: [200, 200, 200],
              tableLineWidth: 0.1,
              margin: { left: x, right: margin },
              tableWidth: maxWidth,
            });

            // CORRECCIÓN 4: Espacio inferior. Aquí debe ir un renglón completo de espacio.
            y = doc.lastAutoTable.finalY + lineHeight; 
          }
        } else if (block.type === "image") {
          const src = block.src;
          if (!src) continue;
          try {
            const base64 = await Promise.race([
              urlToBase64(src),
              new Promise((_, reject) =>
                setTimeout(() => reject(new Error("Timeout")), 5000),
              ),
            ]);
            if (!base64) {
              throw new Error("No se pudo convertir a base64");
            }

            const maxImageWidth = maxWidth * 0.9;
            const maxImageHeight = 100;

            const naturalSize = await new Promise((resolve) => {
              const img = new Image();
              img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
              img.onerror = () => resolve({ width: null, height: null });
              img.src = base64;
            });

            let imgWidth = maxImageWidth;
            if (block.widthPercent != null) {
              imgWidth = Math.min(maxImageWidth, maxImageWidth * (block.widthPercent / 100));
            } else if (block.widthPx != null && naturalSize.width) {
              const widthRatio = block.widthPx / naturalSize.width;
              imgWidth = Math.min(maxImageWidth, maxImageWidth * widthRatio);
            }

            let imgHeight = naturalSize.width && naturalSize.height
              ? (imgWidth * naturalSize.height) / naturalSize.width
              : imgWidth * 0.75;

            if (imgHeight > maxImageHeight) {
              imgHeight = maxImageHeight;
              imgWidth = imgHeight * (naturalSize.width && naturalSize.height
                ? naturalSize.width / naturalSize.height
                : 4 / 3);
            }

            const captionLines = block.caption
              ? doc.splitTextToSize(block.caption, maxWidth)
              : [];
            const captionHeight = captionLines.length * lineHeight;
            y = ensureLocalPageSpace(imgHeight + 5 + captionHeight + blockSpacing, y);

            const imageType = base64.startsWith("data:image/png")
              ? "PNG"
              : base64.startsWith("data:image/jpeg") ||
                base64.startsWith("data:image/jpg")
              ? "JPEG"
              : "JPEG";

            doc.addImage(
              base64,
              imageType,
              x + (maxWidth - imgWidth) / 2,
              y,
              imgWidth,
              imgHeight,
            );
            y += imgHeight + 5;

            if (captionLines.length > 0) {
              doc.setFont("helvetica", "italic");
              doc.setFontSize(9);
              captionLines.forEach((captionLine) => {
                const captionX = block.align === "center"
                  ? x + Math.max(0, (maxWidth - doc.getTextWidth(captionLine)) / 2)
                  : x;
                doc.text(captionLine, captionX, y);
                y += lineHeight;
              });
            }
          } catch (error) {
            console.warn("Error al insertar imagen en PDF:", error);
            y = ensureLocalPageSpace(lineHeight, y);
            doc.setFont("helvetica", "italic");
            doc.setFontSize(10);
            doc.setTextColor(150, 150, 150);
            doc.text("[Imagen no disponible]", x, y);
            y += lineHeight;
          }
        }
      }

      return y;
    };

    // ===== TÍTULO =====
    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(0, 0, 0);
    const titleLines = doc.splitTextToSize(item.nombre, pageWidth - margin * 2);
    doc.text(titleLines, margin, currentY);
    currentY += titleLines.length * 10 + 5;

    // ===== INFORMACIÓN BÁSICA =====
    doc.setFont("helvetica", "italic");
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    const localidadNombre = getLocalidadName(item.localidad);
    const tagValues = Array.isArray(item.tags)
      ? item.tags
      : item.tags
        ? [item.tags]
        : [];
    const tagText = tagValues
      .map((tag) => (typeof tag === "string" ? tag : tag?.nombre))
      .filter((tag) => typeof tag === "string")
      .map((tag) => {
        const trimmedTag = tag.trim();
        if (!trimmedTag) return "";
        const [firstCharacter, ...remainingCharacters] = trimmedTag;
        return `${firstCharacter.toUpperCase()}${remainingCharacters.join("")}`;
      })
      .filter(Boolean)
      .join(", ");
    const infoText = [
      `Municipio: ${municipioNombre}`,
      localidadNombre && `Localidad: ${localidadNombre}`,
      `Categoría: ${item.categoria || "No especificada"}`,
      ["Bienes muebles", "Bienes inmuebles"].includes(item.subcategoria) &&
        getSubcategoryLabel(item.subcategoria),
      tagText && `Etiqueta(s): ${tagText}`,
    ]
      .filter(Boolean)
      .join(" | ");
    const infoLines = doc.splitTextToSize(infoText, pageWidth - margin * 2);
    ensurePageSpace(infoLines.length * 5 + 5);
    doc.text(infoLines, margin, currentY);
    currentY += infoLines.length * 5 + 5;

    drawLine(currentY - 5);

    // ===== DESCRIPCIÓN =====
    currentY += 5;
    ensurePageSpace(20);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text("Descripción", margin, currentY);
    currentY += 8;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(0, 0, 0);
    currentY = await renderDescriptionBlocks(
      descriptionHtml,
      margin,
      currentY,
      pageWidth - margin * 2,
      7.5,
    );
    currentY += 8;

    // ===== AUTORES =====
    const autores = normalizeAutores(item.autores);

    if (autores.length > 0) {
      ensurePageSpace(18);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(0, 0, 0);
      doc.text("Autores", margin, currentY);
      currentY += 7;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      const autoresText = autores.join(", ");
      const autorLines = doc.splitTextToSize(autoresText, pageWidth - margin * 2);
      autorLines.forEach((line) => {
        ensurePageSpace(6);
        doc.text(line, margin, currentY);
        currentY += 5;
      });
      currentY += 5;
    }

    // ===== REFERENCIAS =====
    const referencias = normalizeReferencias(item.referencias);
    if (referencias.length > 0) {
      ensurePageSpace(24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(0, 0, 0);
      doc.text("Referencias", margin, currentY);
      currentY += 7;

      referencias.forEach((referencia, index) => {
        const titulo = referencia.titulo.trim() || `Referencia ${index + 1}`;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        const tituloLines = doc.splitTextToSize(
          `${index + 1}. ${titulo}`,
          pageWidth - margin * 2,
        );
        const autor = referencia.autorInstitucion.trim();
        const url = referencia.url.trim();
        doc.setFont("helvetica", "normal");
        const autorLines = autor
          ? doc.splitTextToSize(`${autor}.`, pageWidth - margin * 2)
          : [];
        const urlLines = url
          ? doc.splitTextToSize(url, pageWidth - margin * 2)
          : [];

        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.setTextColor(0, 0, 0);
        tituloLines.forEach((line) => {
          ensurePageSpace(6);
          doc.text(line, margin, currentY);
          currentY += 5;
        });

        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        for (const line of autorLines) {
          ensurePageSpace(6);
          doc.text(line, margin, currentY);
          currentY += 5;
        }

        for (const line of urlLines) {
          ensurePageSpace(6);
          if (isAllowedReferenceUrl(url)) {
            doc.textWithLink(line, margin, currentY, { url });
          } else {
            doc.text(line, margin, currentY);
          }
          currentY += 5;
        }

        currentY += 2;
      });
      currentY += 5;
    }

    // ===== RECURSOS RELACIONADOS =====
    if (item.links && item.links.length > 0) {
      ensurePageSpace(24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(0, 0, 0);
      doc.text("Recursos relacionados", margin, currentY);
      currentY += 7;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      for (let i = 0; i < item.links.length; i++) {
        const link = item.links[i];
        const url = link?.url || link?.href || String(link || "");
        const title = link?.titulo || link?.title || url;
        if (!url) continue;
        const linkText = `${title}: ${url}`;
        const lineItems = doc.splitTextToSize(linkText, pageWidth - margin * 2);
        lineItems.forEach((line) => {
          if (currentY > contentBottom) {
            doc.addPage();
            currentY = margin;
          }
          doc.textWithLink(line, margin, currentY, { url });
          currentY += 5;
        });
        currentY += 2;
      }
      currentY += 10;
    }

    // ===== FUENTES DE CONSULTA =====
    // if (item.links && item.links.length > 0) {
    //   ensurePageSpace(24);

    //   doc.setFont("helvetica", "bold");
    //   doc.setFontSize(12);
    //   doc.setTextColor(0, 0, 0);
    //   doc.text("Fuentes de consulta", margin, currentY);
    //   currentY += 7;

    //   doc.setFont("helvetica", "normal");
    //   doc.setFontSize(10);
    //   doc.setTextColor(0, 0, 0);
    //   for (let i = 0; i < item.links.length; i++) {
    //     const link = item.links[i];
    //     const url = link?.url || link?.href || String(link || "");
    //     const title = link?.titulo || link?.title || url;
    //     if (!url) continue;
    //     const sourceText = `${title}: ${url}`;
    //     const sourceLines = doc.splitTextToSize(
    //       sourceText,
    //       pageWidth - margin * 2,
    //     );
    //     sourceLines.forEach((line) => {
    //       if (currentY > doc.internal.pageSize.getHeight() - margin) {
    //         doc.addPage();
    //         currentY = margin;
    //       }
    //       doc.textWithLink(line, margin, currentY, { url });
    //       currentY += 5;
    //     });
    //     currentY += 2;
    //   }
    //   currentY += 10;
    // }

    // ===== CITACIÓN =====
    const autoresParaCitacion = parseAutores(item.autores);
    const requiereRevisionAutores = autoresParaCitacion.some(
      (autor) => typeof autor === "string",
    );
    const autoresAPA = formatAutoresAPA(
      autoresParaCitacion.filter((autor) => typeof autor !== "string"),
    );
    const fechaConsulta = new Intl.DateTimeFormat("es-MX", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
    const citationUrl =
      municipioNombre && municipioNombre !== "Municipio"
        ? `${window.location.origin}${buildCanonicalPatrimonioPath(
            item,
            municipioNombre,
          )}`
        : null;

    ensurePageSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(0, 0, 0);
    doc.text("Citación", margin, currentY);
    currentY += 7;

    const renderCitationParagraph = (text) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.setTextColor(0, 0, 0);
      const lines = doc.splitTextToSize(text, pageWidth - margin * 2);
      lines.forEach((line) => {
        ensurePageSpace(6);
        doc.text(line, margin, currentY);
        currentY += 5;
      });
    };

    if (requiereRevisionAutores) {
      renderCitationParagraph(
        "La autoría requiere revisión manual: este patrimonio contiene colaboradores registrados en el formato anterior, sin nombre(s) y apellido(s) separados. No se generó una referencia APA para evitar inferir apellidos o iniciales.",
      );
    } else if (!citationUrl) {
      renderCitationParagraph(
        "No se pudo generar la cita porque falta información para construir la URL pública canónica de este patrimonio.",
      );
    } else {
      const citationSegments = [
        ...(autoresAPA
          ? [{ text: `${autoresAPA} (s. f.). ` }]
          : []),
        { text: item.nombre, italic: true },
        {
          text: autoresAPA
            ? `. Patrimonio Sonorense. Recuperado el ${fechaConsulta}, de `
            : `. (s. f.). Patrimonio Sonorense. Recuperado el ${fechaConsulta}, de `,
        },
        { text: citationUrl, link: true },
      ];
      const citationLines = [{ parts: [], width: 0 }];
      let pendingSpace = false;
      const citationWidth = pageWidth - margin * 2;
      const startCitationLine = () =>
        citationLines.push({ parts: [], width: 0 });

      citationSegments.forEach((segment) => {
        const fontStyle = segment.italic ? "italic" : "normal";
        doc.setFont("helvetica", fontStyle);
        doc.setFontSize(10);
        const tokens = segment.text.match(/\s+|\S+/g) || [];

        tokens.forEach((token) => {
          if (/^\s+$/.test(token)) {
            pendingSpace = true;
            return;
          }

          const tokenLines = doc.splitTextToSize(token, citationWidth);
          tokenLines.forEach((tokenLine, index) => {
            if (index > 0) startCitationLine();
            let line = citationLines[citationLines.length - 1];
            const space = pendingSpace && line.parts.length > 0 ? " " : "";
            const spaceWidth = space ? doc.getTextWidth(space) : 0;
            const tokenWidth = doc.getTextWidth(tokenLine);

            if (
              line.parts.length > 0 &&
              line.width + spaceWidth + tokenWidth > citationWidth
            ) {
              startCitationLine();
              line = citationLines[citationLines.length - 1];
            } else if (space) {
              line.parts.push({ text: space, italic: segment.italic });
              line.width += spaceWidth;
            }

            pendingSpace = false;
            line.parts.push({
              text: tokenLine,
              italic: segment.italic,
              link: segment.link,
            });
            line.width += tokenWidth;
          });
        });
      });

      citationLines.forEach((line) => {
        ensurePageSpace(6);
        let x = margin;
        line.parts.forEach((part) => {
          doc.setFont("helvetica", part.italic ? "italic" : "normal");
          doc.setFontSize(10);
          if (part.link) {
            doc.setTextColor(36, 93, 145);
            doc.textWithLink(part.text, x, currentY, { url: citationUrl });
          } else {
            doc.setTextColor(0, 0, 0);
            doc.text(part.text, x, currentY);
          }
          x += doc.getTextWidth(part.text);
        });
        currentY += 5;
      });
    }

    // ===== GALERÍA =====
    if (images && images.length > 0) {
      currentY += 4;
      ensurePageSpace(24);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(0, 0, 0);
      doc.text("Galería", margin, currentY);
      currentY += 8;

      const imagesPerRow = 3;
      const gap = 3;
      const availableWidth = pageWidth - margin * 2 - gap * (imagesPerRow - 1);
      const imageWidth = availableWidth / imagesPerRow;
      const imageHeight = imageWidth * 0.75;
      const imagesToShow = Math.min(images.length, 6);

      let rowY = currentY;

      for (let i = 0; i < imagesToShow; i++) {
        try {
          const base64Image = await urlToBase64(images[i]);
          if (base64Image) {
            const colIndex = i % imagesPerRow;

            if (colIndex === 0 && i > 0) {
              rowY += imageHeight + gap;
            }

            if (
              rowY + imageHeight >
              contentBottom
            ) {
              doc.addPage();
              rowY = margin;
            }

            doc.addImage(
              base64Image,
              "JPEG",
              margin + colIndex * (imageWidth + gap),
              rowY,
              imageWidth,
              imageHeight,
            );
          }
        } catch (error) {
          console.error(`Error procesando imagen ${i}:`, error);
        }
      }
      currentY = rowY + imageHeight + gap + 15;
    }

    // ===== AGREGAR PIE DE PÁGINA EN TODAS LAS PÁGINAS =====
    const generatedAt = new Date();
    const formattedDate = generatedAt.toLocaleString("es-ES", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    const footerLabel = "Última consulta:";
    const licenseText =
      "Esta obra está bajo una licencia de Creative Commons Reconocimiento-NoComercial-CompartirIgual 4.0 Internacional.";
    const licenseURL = "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es";
    const licenseResponse = await fetch(licenseLogo);
    if (!licenseResponse.ok) {
      throw new Error("No se pudo cargar la imagen de licencia Creative Commons.");
    }
    const licenseBlob = await licenseResponse.blob();
    const licenseImageData = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () =>
        reject(reader.error || new Error("No se pudo leer la imagen de licencia."));
      reader.readAsDataURL(licenseBlob);
    });
    const licenseImageWidth = 18;
    const licenseImageHeight = (licenseImageWidth * 31) / 88;
    const licenseTextWidth =
      pageWidth - margin * 2 - licenseImageWidth - 3;
    const licenseTextLineHeight = 3;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    const licenseTextLines = doc.splitTextToSize(
      licenseText,
      licenseTextWidth,
    );
    const licenseTextBlockWidth = Math.max(
      ...licenseTextLines.map((line) => doc.getTextWidth(line)),
    );
    const licenseBlockWidth =
      licenseImageWidth + 3 + licenseTextBlockWidth;
    const licenseBlockX = (pageWidth - licenseBlockWidth) / 2;
    const licenseTextX = licenseBlockX + licenseImageWidth + 3;
    const totalPages = doc.internal.pages.length - 1; // Restar 1 porque la primera entrada es undefined

    // Iterar sobre todas las páginas para agregar el pie de página
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      doc.setPage(pageNum);
      
      // Dibujar línea separadora discreta
      doc.setDrawColor(200, 200, 200);
      doc.line(margin, footerDividerY, pageWidth - margin, footerDividerY);

      const licenseCenterY = (footerDividerY + sourceStartY) / 2;
      const licenseImageY = licenseCenterY - licenseImageHeight / 2;
      doc.addImage(
        licenseImageData,
        "PNG",
        licenseBlockX,
        licenseImageY,
        licenseImageWidth,
        licenseImageHeight,
      );
      doc.link(
        licenseBlockX,
        licenseImageY,
        licenseImageWidth,
        licenseImageHeight,
        { url: licenseURL },
      );

      const licenseTextStartY =
        licenseCenterY -
        ((licenseTextLines.length - 1) * licenseTextLineHeight) / 2;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.setTextColor(36, 93, 145);
      licenseTextLines.forEach((line, index) => {
        doc.textWithLink(
          line,
          licenseTextX,
          licenseTextStartY + index * licenseTextLineHeight,
          { url: licenseURL },
        );
      });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(36, 93, 145);
      sourceURLLines.forEach((line, index) => {
        const lineY = sourceStartY + index * sourceLineHeight;
        const lineWidth = doc.getTextWidth(line);
        const lineX = (pageWidth - lineWidth) / 2;
        doc.textWithLink(line, lineX, lineY, { url: sourceURL });
        doc.setDrawColor(36, 93, 145);
        doc.setLineWidth(0.15);
        doc.line(lineX, lineY + 0.6, lineX + lineWidth, lineY + 0.6);
      });
      
      // Dibujar texto del pie de página
      doc.setFontSize(9);
      doc.setTextColor(100, 100, 100);
      
      // Centrar el texto horizontalmente
      doc.setFont("helvetica", "italic");
      const labelWidth = doc.getTextWidth(footerLabel);
      doc.setFont("helvetica", "normal");
      const dateWidth = doc.getTextWidth(` ${formattedDate}`);
      const footerX = (pageWidth - labelWidth - dateWidth) / 2;

      doc.setFont("helvetica", "italic");
      doc.text(footerLabel, footerX, footerY);
      doc.setFont("helvetica", "normal");
      doc.text(` ${formattedDate}`, footerX + labelWidth, footerY);
    }

    doc.save(
      `${String(item.nombre || "")
        .trim()
        .replace(/[\\/:*?"<>|]/g, " ")
        .replace(/\s+/g, " ")
        .replace(/(?:\.pdf)+$/i, "")
        .trim() || "Patrimonio"} - Patrimoniosonorense.mx.pdf`,
    );
  } catch (error) {
    console.error("Error generating PDF:", error);
    alert("Error al generar el PDF.");
  }
};

function PatrimonioDetailEntry({ item, municipioNombre, detailPath, onOpenDetail }) {
  const [isImageOpen, setIsImageOpen] = useState(false);
  const [isShareMenuOpen, setIsShareMenuOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [descriptionDisclosure, setDescriptionDisclosure] = useState({
    item,
    expanded: false,
  });
  const [descriptionTab, setDescriptionTab] = useState({
    item,
    language: "es",
  });
  const [areAuthorsExpanded, setAreAuthorsExpanded] = useState(false);
  const [isLicenseExpanded, setIsLicenseExpanded] = useState(false);
  const [areReferencesExpanded, setAreReferencesExpanded] = useState(false);
  const [areRelatedResourcesExpanded, setAreRelatedResourcesExpanded] =
    useState(false);
  const [isCitationExpanded, setIsCitationExpanded] = useState(false);
  const isDescriptionExpanded =
    descriptionDisclosure.item === item && descriptionDisclosure.expanded;
  const images = useMemo(() => buildImageList(item), [item]);
  const descriptions = useMemo(() => {
    const availableDescriptions = [
      { language: "es", label: "Español", html: sanitizeWebDescription(item.descripcion) },
      { language: "en", label: "English", html: sanitizeWebDescription(item.descripcion_en) },
      {
        language: "indigena",
        label:
          ETIQUETAS_IDIOMAS_INDIGENAS[item.idioma_indigena] ||
          item.idioma_indigena ||
          "Lengua originaria",
        html: sanitizeWebDescription(item.descripcion_indigena),
      },
    ];
    return availableDescriptions.filter(
      (description) =>
        description.language === "es" || descriptionHasContent(description.html),
    );
  }, [
    item.descripcion,
    item.descripcion_en,
    item.descripcion_indigena,
    item.idioma_indigena,
  ]);
  const selectedDescriptionLanguage =
    descriptionTab.item === item ? descriptionTab.language : "es";
  const pdfDescriptionHtml =
    selectedDescriptionLanguage === "en"
      ? item.descripcion_en
      : selectedDescriptionLanguage === "indigena"
        ? item.descripcion_indigena
        : item.descripcion;
  const pdfDescriptionLanguage =
    descriptions.find(
      (description) => description.language === selectedDescriptionLanguage,
    )?.label ||
    (selectedDescriptionLanguage === "indigena"
      ? item.idioma_indigena || "Lengua originaria"
      : selectedDescriptionLanguage === "en"
        ? "English"
        : "Español");
  const descriptionHtml =
    descriptions.find(
      (description) => description.language === selectedDescriptionLanguage,
    )?.html || descriptions[0].html;
  const descriptionPreview = useMemo(
    () => createDescriptionPreview(descriptionHtml),
    [descriptionHtml],
  );

  const tags = Array.isArray(item.tags) ? item.tags : [];
  const ubicaciones = Array.isArray(item.ubicaciones) ? item.ubicaciones : [];
  const localidadNombre = getLocalidadName(item.localidad);
  const autoresParaCitacion = parseAutores(item.autores);
  const autores = autoresParaCitacion.map((autor) =>
    typeof autor === "string"
      ? autor
      : `${autor.nombre} ${autor.apellido}`,
  );
  const requiereRevisionAutores = autoresParaCitacion.some(
    (autor) => typeof autor === "string",
  );
  const citaAutores = formatAutoresAPA(
    autoresParaCitacion.filter((autor) => typeof autor !== "string"),
  );
  const fechaConsulta = new Intl.DateTimeFormat("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date());
  const citationUrl =
    typeof window !== "undefined" &&
    municipioNombre &&
    municipioNombre !== "Municipio"
      ? `${window.location.origin}${buildCanonicalPatrimonioPath(
          item,
          municipioNombre,
        )}`
      : null;
  const referencias = normalizeReferencias(item.referencias).filter(
    (reference) => isAllowedReferenceUrl(reference.url),
  );
  const links = Array.isArray(item.links) ? item.links : [];
  const mainLocation = ubicaciones[0] || { lat: item.lat, lng: item.lng };

  const navigate = useNavigate();
  const location = useLocation();
  const adminBase = location.pathname.startsWith("/admin") ? "/admin" : "";

  const formatTag = (tag) => {
    if (typeof tag === "string") return tag;
    if (tag && typeof tag.nombre === "string") return tag.nombre;
    return String(tag ?? "");
  };

  const handleCategoryClick = (categoria) => {
    if (!categoria) return;
    navigate(
      `${adminBase}/explorar/categoria/${encodeURIComponent(normalizeCategoryKey(categoria))}`,
    );
  };

  const handleSubcategoryClick = (subcategoria) => {
    if (!["Bienes muebles", "Bienes inmuebles"].includes(subcategoria)) return;
    navigate(
      `${adminBase}/explorar/subcategoria/${subcategoria.toLowerCase().replace(/\s+/g, "-")}`,
    );
  };

  const handleTagClick = (tag) => {
    const value = formatTag(tag).trim();
    if (!value) return;
    navigate(
      `${adminBase}/explorar/tag/${encodeURIComponent(value.toLowerCase())}`,
    );
  };

  const googleMapsUrl =
    mainLocation.lat != null && mainLocation.lng != null
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${mainLocation.lat},${mainLocation.lng}`)}`
      : null;

  const appleMapsUrl =
    mainLocation.lat != null && mainLocation.lng != null
      ? `https://maps.apple.com/?ll=${encodeURIComponent(`${mainLocation.lat},${mainLocation.lng}`)}&q=${encodeURIComponent(`${mainLocation.lat},${mainLocation.lng}`)}`
      : null;
  const shareUrl = window.location.href;
  const shareTitle = `${item.nombre} - Patrimonio Cultural de Sonora`;

  const handleCopyLink = async () => {
    let copied = false;

    try {
      await navigator.clipboard.writeText(shareUrl);
      copied = true;
    } catch {
      const input = document.createElement("textarea");
      input.value = shareUrl;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      copied = document.execCommand("copy");
      input.remove();
    }

    if (!copied) return;
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2000);
  };

  const prevImage = () => {
    setCurrentImageIndex(
      (current) => (current - 1 + images.length) % images.length,
    );
  };

  const nextImage = () => {
    setCurrentImageIndex((current) => (current + 1) % images.length);
  };

  useEffect(() => {
    setCurrentImageIndex(0);
  }, [item]);

  return (
    <article className="detail-entry">
      <div className="detail-header">
        <div className="detail-header-content">
          <h2 className="detail-title">
            {detailPath ? (
              <Link
                className="detail-entry-title-link"
                to={detailPath}
                onClick={onOpenDetail}
              >
                {item.nombre}
              </Link>
            ) : (
              item.nombre
            )}
          </h2>
          <p className="detail-subtitle">
            Municipio: {municipioNombre}
            {localidadNombre && ` | Localidad: ${localidadNombre}`}
          </p>
        </div>
      </div>

      <div className="detail-layout">
        <section className="detail-card">
          <div
            className="detail-image-container"
            aria-label={`Galería de ${item.nombre}`}
          >
            <img
              src={images[currentImageIndex]}
              alt={`${item.nombre} foto ${currentImageIndex + 1}`}
              className="detail-image"
              onClick={() => setIsImageOpen(true)}
              onError={(e) => {
                e.target.src = "https://placehold.co/600x400?text=Sin+imagen";
              }}
            />
            <button
              className="image-zoom"
              type="button"
              onClick={() => setIsImageOpen(true)}
              aria-label="Ver imagen en grande"
            >
              ⤢
            </button>
          </div>

          {images.length > 1 && (
            <div className="detail-carousel-controls">
              <button
                type="button"
                className="btn-secondary"
                onClick={prevImage}
              >
                Anterior
              </button>
              <span className="carousel-counter">
                {currentImageIndex + 1} / {images.length}
              </span>
              <button type="button" className="btn-primary" onClick={nextImage}>
                Siguiente
              </button>
            </div>
          )}

          {images.length > 1 && (
            <div className="detail-thumbnails">
              {images.map((src, index) => (
                <button
                  key={`${src}-${index}`}
                  type="button"
                  onClick={() => setCurrentImageIndex(index)}
                  className={`thumb-button ${index === currentImageIndex ? "active" : ""}`}
                  aria-label={`Ver imagen ${index + 1}`}
                >
                  <img
                    src={src}
                    alt={`${item.nombre} miniatura ${index + 1}`}
                  />
                </button>
              ))}
            </div>
          )}

          <div className="detail-info">
            <div className="detail-description-section">
              <div className="detail-description-tabs" role="tablist" aria-label="Idioma de la descripción">
                {descriptions.map((description) => (
                  <button
                    key={description.language}
                    id={`description-tab-${item.id}-${description.language}`}
                    className={`detail-description-tab${selectedDescriptionLanguage === description.language ? " active" : ""}`}
                    type="button"
                    role="tab"
                    aria-selected={selectedDescriptionLanguage === description.language}
                    aria-controls={`detail-description-${item.id}`}
                    onClick={() =>
                      setDescriptionTab({ item, language: description.language })
                    }
                  >
                    {description.label}
                  </button>
                ))}
              </div>
              <div
                className={`detail-description ${isDescriptionExpanded ? "expanded" : ""}`}
                id={`detail-description-${item.id}`}
                role="tabpanel"
                aria-labelledby={`description-tab-${item.id}-${selectedDescriptionLanguage}`}
                dangerouslySetInnerHTML={{
                  __html: isDescriptionExpanded
                    ? descriptionHtml
                    : descriptionPreview.html,
                }}
              />
              {descriptionPreview.hasMore && (
                <button
                  className="detail-description-toggle"
                  type="button"
                  aria-label={
                    isDescriptionExpanded
                      ? "Contraer descripción"
                      : "Expandir descripción"
                  }
                  aria-expanded={isDescriptionExpanded}
                  aria-controls={`detail-description-${item.id}`}
                  onClick={() =>
                    setDescriptionDisclosure((current) => ({
                      item,
                      expanded:
                        current.item === item ? !current.expanded : true,
                    }))
                  }
                >
                  <span
                    className="detail-description-toggle-icon"
                    aria-hidden="true"
                  >
                    ▼
                  </span>
                  {!isDescriptionExpanded && (
                    <span className="detail-description-toggle-label">Leer más</span>
                  )}
                </button>
              )}
            </div>

            {autores.length > 0 && (
              <section className="detail-references">
                <button
                  className="detail-references-toggle"
                  type="button"
                  aria-expanded={areAuthorsExpanded}
                  aria-controls={`detail-authors-content-${item.id}`}
                  onClick={() =>
                    setAreAuthorsExpanded((expanded) => !expanded)
                  }
                >
                  <span
                    className="detail-references-toggle-icon"
                    aria-hidden="true"
                  >
                    ▶
                  </span>
                  <span>Colaborador(es)</span>
                </button>
                <div
                  className="detail-references-content"
                  id={`detail-authors-content-${item.id}`}
                  hidden={!areAuthorsExpanded}
                >
                  <div>{autores.join(", ")}</div>
                </div>
              </section>
            )}

            {referencias.length > 0 && (
              <section className="detail-references">
                <button
                  className="detail-references-toggle"
                  type="button"
                  aria-expanded={areReferencesExpanded}
                  aria-controls={`detail-references-content-${item.id}`}
                  onClick={() =>
                    setAreReferencesExpanded((expanded) => !expanded)
                  }
                >
                  <span
                    className="detail-references-toggle-icon"
                    aria-hidden="true"
                  >
                    ▶
                  </span>
                  <span>Referencias</span>
                </button>
                <div
                  className="detail-references-content"
                  id={`detail-references-content-${item.id}`}
                  hidden={!areReferencesExpanded}
                >
                  <ul className="detail-references-list">
                    {referencias.map((reference, index) => (
                      <li className="detail-reference-item" key={index}>
                        <a
                          className="detail-reference-title"
                          href={reference.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {reference.titulo || "Consultar referencia"}
                        </a>
                        {reference.autorInstitucion && (
                          <span className="detail-reference-author">
                            {reference.autorInstitucion}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            {links.length > 0 && (
              <section className="detail-links">
                <button
                  className="detail-links-toggle"
                  type="button"
                  aria-expanded={areRelatedResourcesExpanded}
                  aria-controls={`detail-links-content-${item.id}`}
                  onClick={() =>
                    setAreRelatedResourcesExpanded((expanded) => !expanded)
                  }
                >
                  <span className="detail-links-toggle-icon" aria-hidden="true">
                    ▶
                  </span>
                  <span>Recursos relacionados</span>
                </button>
                <div
                  className="detail-links-content"
                  id={`detail-links-content-${item.id}`}
                  hidden={!areRelatedResourcesExpanded}
                >
                  <ul className="links-list">
                    {links.map((link, idx) => (
                      <li key={idx}>
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {link.titulo}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            <section className="detail-references">
              <button
                className="detail-references-toggle"
                type="button"
                aria-expanded={isCitationExpanded}
                aria-controls={`detail-citation-content-${item.id}`}
                onClick={() =>
                  setIsCitationExpanded((expanded) => !expanded)
                }
              >
                <span
                  className="detail-references-toggle-icon"
                  aria-hidden="true"
                >
                  ▶
                </span>
                <span>Citación</span>
              </button>
              <div
                className="detail-references-content"
                id={`detail-citation-content-${item.id}`}
                hidden={!isCitationExpanded}
              >
                {requiereRevisionAutores ? (
                  <p role="status">
                    La autoría requiere revisión manual: este patrimonio
                    contiene colaboradores registrados en el formato anterior,
                    sin nombre(s) y apellido(s) separados. No se generó una
                    referencia APA para evitar inferir apellidos o iniciales.
                  </p>
                ) : !citationUrl ? (
                  <p role="status">
                    No se pudo generar la cita porque falta información para
                    construir la URL pública canónica de este patrimonio.
                  </p>
                ) : (
                  <p>
                    {citaAutores ? (
                      <>
                        {citaAutores} (s. f.). <em>{item.nombre}</em>.
                      </>
                    ) : (
                      <>
                        <em>{item.nombre}</em>. (s. f.).
                      </>
                    )}{" "}
                    Patrimonio Sonorense. Recuperado el {fechaConsulta}, de{" "}
                    <a
                      href={citationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {citationUrl}
                    </a>
                  </p>
                )}
              </div>
            </section>

            <section className="detail-license">
              <button
                className="detail-license-toggle"
                type="button"
                aria-expanded={isLicenseExpanded}
                aria-controls={`detail-license-content-${item.id}`}
                onClick={() => setIsLicenseExpanded((expanded) => !expanded)}
              >
                <span
                  className="detail-license-toggle-icon"
                  aria-hidden="true"
                >
                  ▶
                </span>
                <span>Licencia</span>
              </button>
              <div
                className="detail-license-content"
                id={`detail-license-content-${item.id}`}
                hidden={!isLicenseExpanded}
              >
                <a
                  href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img
                    src={licenseLogo}
                    alt="Licencia Creative Commons BY-NC-SA"
                    width="88"
                    height="31"
                  />
                </a>
                <p>
                  <a
                    href="https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Esta obra está bajo una licencia de Creative Commons
                    Reconocimiento-NoComercial-CompartirIgual 4.0 Internacional.
                  </a>
                </p>
              </div>
            </section>

            <div className="detail-category-below">
              Categoría:{" "}
              <button
                type="button"
                className={`category-badge ${getCategoryClass(item.categoria)}`}
                onClick={() => handleCategoryClick(item.categoria)}
              >
                {displayCategoryLabel(item.categoria)}
              </button>
            </div>

            {["Bienes muebles", "Bienes inmuebles"].includes(item.subcategoria) && (
              <div className="detail-category-below">
                Subcategoría:{" "}
                <button
                  type="button"
                  className={`category-badge ${getCategoryClass(item.categoria)}`}
                  onClick={() => handleSubcategoryClick(item.subcategoria)}
                >
                  {getSubcategoryLabel(item.subcategoria)}
                </button>
              </div>
            )}

            <div className="detail-tags-below">
              {tags.length > 0 ? (
                <>
                  Etiqueta{tags.length > 1 ? "s" : ""}:{" "}
                  {tags.map((tag, index) => (
                    <button
                      key={index}
                      type="button"
                      className="tag-badge"
                      onClick={() => handleTagClick(tag)}
                    >
                      {formatTag(tag)}
                    </button>
                  ))}
                </>
              ) : (
                <>
                  Etiquetas: <span className="tag-badge">Sin etiquetas</span>
                </>
              )}
            </div>
            <div className="detail-actions">
              <button
                className="detail-map-link"
                type="button"
                onClick={() =>
                  downloadPatrimonioPDF(
                    item,
                    municipioNombre,
                    images,
                    pdfDescriptionHtml,
                    pdfDescriptionLanguage,
                  )
                }
                aria-label="Descargar información en PDF"
                title="Descargar información del patrimonio"
              >
                Descargar PDF
              </button>
              <div className="detail-share">
                <button
                  className="detail-share-trigger"
                  type="button"
                  aria-expanded={isShareMenuOpen}
                  aria-controls={`share-options-${item.id}`}
                  onClick={() => setIsShareMenuOpen((open) => !open)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <path d="m8.7 10.6 6.6-4.2M8.7 13.4l6.6 4.2" />
                  </svg>
                  Compartir
                </button>
                {isShareMenuOpen && (
                  <div
                    className="detail-share-options"
                    id={`share-options-${item.id}`}
                    aria-label="Opciones para compartir"
                  >
                    <a
                      className="detail-share-option"
                      href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Compartir en Facebook"
                      data-tooltip="Compartir en Facebook"
                      title="Compartir en Facebook"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.5 1.6-1.5h1.7V3.9c-.3 0-1.4-.1-2.6-.1-2.6 0-4.4 1.6-4.4 4.5V10H7v3h2.8v8h3.7Z" />
                      </svg>
                    </a>
                    <a
                      className="detail-share-option"
                      href={`https://wa.me/?text=${encodeURIComponent(`${shareTitle} ${shareUrl}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Compartir por WhatsApp"
                      data-tooltip="Compartir por WhatsApp"
                      title="Compartir por WhatsApp"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.3-4.1A8 8 0 1 1 20 11.5Z" />
                        <path d="M8.4 8.2c.2-.4.4-.5.7-.5h.5c.2 0 .4.1.5.4l.8 1.7c.1.2.1.4-.1.6l-.6.7c-.2.2-.2.4 0 .6.7 1 1.5 1.8 2.5 2.4.3.2.5.2.7 0l.7-.7c.2-.2.4-.2.6-.1l1.6.8c.3.1.4.3.4.5v.5c0 .3-.1.5-.4.7-.5.4-1.3.5-2 .3-1.2-.4-2.5-1.1-3.8-2.4-1.3-1.3-2-2.6-2.4-3.8-.2-.7-.1-1.5.3-2Z" />
                      </svg>
                    </a>
                    <a
                      className="detail-share-option"
                      href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Compartir en X"
                      data-tooltip="Compartir en X"
                      title="Compartir en X"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M5 4l14 16M19 4 5 20" />
                      </svg>
                    </a>
                    <a
                      className="detail-share-option"
                      href={`mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(shareUrl)}`}
                      aria-label="Enviar por correo"
                      data-tooltip="Enviar por correo"
                      title="Enviar por correo"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m4 7 8 6 8-6" />
                      </svg>
                    </a>
                    <button
                      className="detail-share-option"
                      type="button"
                      onClick={handleCopyLink}
                      aria-label="Copiar enlace"
                      data-tooltip="Copiar enlace"
                      title="Copiar enlace"
                    >
                      {linkCopied ? (
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="m5 12 4 4L19 6" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M10 13a5 5 0 0 0 7.1 0l2-2A5 5 0 0 0 12 3.9l-1.1 1.1M14 11a5 5 0 0 0-7.1 0l-2 2A5 5 0 0 0 12 20.1l1.1-1.1" />
                        </svg>
                      )}
                    </button>
                    {linkCopied && (
                      <span className="detail-share-status" role="status" aria-live="polite">
                        Enlace copiado
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        <aside className="detail-location">
          <h2 className="section-title">Ubicación</h2>
          <div className="detail-map">
            <MapView
              patrimonios={[item]}
              center={[
                mainLocation.lat ?? 29.0729,
                mainLocation.lng ?? -110.9559,
              ]}
              zoom={15}
              interactive={false}
            />
          </div>
          {ubicaciones.length > 0 &&
            (municipioNombre || localidadNombre) && (
              <p className="detail-location-summary">
                {[municipioNombre, localidadNombre].filter(Boolean).join(" | ")}
              </p>
            )}
          {ubicaciones.length > 1 && (
            <div className="detail-location-list">
              <h3 className="section-subtitle">
                {ubicaciones.length === 1 ? "Ubicación" : "Ubicaciones"}
              </h3>
              <ul>
                {ubicaciones.map((ubi, index) => (
                  <li
                    key={`${ubi.lat}-${ubi.lng}-${index}`}
                    className="location-item"
                  >
                    <div className="location-name">
                      {ubi.nombre_punto || `Ubicación ${index + 1}`}
                    </div>
                    <div className="location-meta">
                      {ubi.municipio || municipioNombre}
                    </div>
                    {ubi.lat != null && ubi.lng != null && (
                      <a
                        className="location-open-link"
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${ubi.lat},${ubi.lng}`)}`}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        Abrir ubicación
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {googleMapsUrl && appleMapsUrl && (
            <div className="detail-map-actions">
              <span className="detail-map-actions-label">
                Abrir ubicación en:
              </span>
              <div className="detail-map-buttons">
                <a
                  className="detail-map-action-link"
                  href={googleMapsUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <img
                    src={androidLogo}
                    alt="Google Maps"
                    className="detail-map-action-icon"
                  />
                  Google Maps
                </a>
                <a
                  className="detail-map-action-link"
                  href={appleMapsUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <img
                    src={appleLogo}
                    alt="Apple Maps"
                    className="detail-map-action-icon"
                  />
                  Apple Maps
                </a>
              </div>
            </div>
          )}
        </aside>
      </div>

      {isImageOpen && (
        <div
          className="image-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setIsImageOpen(false)}
        >
          <div
            className="image-modal-inner"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Cerrar imagen"
              className="image-modal-close"
              onClick={() => setIsImageOpen(false)}
            >
              ×
            </button>
            <img
              src={images[currentImageIndex]}
              alt={`${item.nombre} imagen ampliada`}
              className="image-modal-img"
            />
            {images.length > 1 && (
              <div className="image-modal-nav">
                <button type="button" onClick={prevImage}>
                  Anterior
                </button>
                <button type="button" onClick={nextImage}>
                  Siguiente
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function Detail() {
  // 1. TODOS LOS HOOKS DECLARADOS AL PRINCIPIO
  const { id, slug, municipio, localidad: localidadSlug } = useParams();
  const location = useLocation(); // <-- Mover aquí para evitar violar la regla de Hooks
  const navigate = useNavigate();
  const navigationPatrimonioId = location.state?.patrimonioId;
  const patrimonioLookupKey = id
    ? `id:${id}`
    : navigationPatrimonioId
      ? `id:${navigationPatrimonioId}`
      : `slug:${JSON.stringify([municipio || "", localidadSlug || "", slug || ""])}`;
  const [patrimonioResult, setPatrimonioResult] = useState({
    key: null,
    value: undefined,
  });
  const pathSegments = location.pathname
    .split("/")
    .filter(Boolean);
  const isPatrimonioIdPath = pathSegments.at(-2) === "patrimonio";
  const pathDetailIdentifier = pathSegments.at(-1);
  const patrimonioMatchesPath = patrimonioResult.value
    ? isPatrimonioIdPath
      ? String(patrimonioResult.value.id) === pathDetailIdentifier
      : slugify(patrimonioResult.value.nombre) === slugify(pathDetailIdentifier)
    : true;
  const patrimonio =
    patrimonioResult.key === patrimonioLookupKey && patrimonioMatchesPath
      ? patrimonioResult.value
      : undefined;
  const [municipios, setMunicipios] = useState([]);
  const [municipioPatrimonios, setMunicipioPatrimonios] = useState([]);
  const [selectedMunicipioId, setSelectedMunicipioId] = useState(null);
  const [municipioLoading, setMunicipioLoading] = useState(false);
  const [busquedaMunicipio, setBusquedaMunicipio] = useState("");
  const [categoriaMunicipio, setCategoriaMunicipio] = useState("");
  const [municipioVisibleCount, setMunicipioVisibleCount] = useState(
    RESULTADOS_POR_CARGA,
  );
  const [selectedLocalidad, setSelectedLocalidad] = useState(null);
  const [localidadPatrimonios, setLocalidadPatrimonios] = useState([]);
  const [localidadLoading, setLocalidadLoading] = useState(false);
  const [busquedaLocalidad, setBusquedaLocalidad] = useState("");
  const [categoriaLocalidad, setCategoriaLocalidad] = useState("");
  const [localidadVisibleCount, setLocalidadVisibleCount] = useState(
    RESULTADOS_POR_CARGA,
  );
  const [mostrarBotonVolver, setMostrarBotonVolver] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const scrollTimeoutRef = useRef(null);
  const botonVolverRef = useRef(null);

  const toggleVisibleResults = (setVisibleCount, totalResults) => {
    setVisibleCount((currentCount) =>
      currentCount < totalResults
        ? Math.min(currentCount + RESULTADOS_POR_CARGA, totalResults)
        : RESULTADOS_POR_CARGA,
    );
  };

  useEffect(() => {
    if (selectedMunicipioId) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  }, [selectedMunicipioId]);

  useEffect(() => {
    let isCurrentRequest = true;
    const separatorIndex = patrimonioLookupKey.indexOf(":");
    const lookupType = patrimonioLookupKey.slice(0, separatorIndex);
    const lookupValue = patrimonioLookupKey.slice(separatorIndex + 1);

    const cargarDatos = async () => {
      setPatrimonioResult({ key: patrimonioLookupKey, value: undefined });

      try {
        const municipiosData = await getMunicipios();
        if (!isCurrentRequest) return;

        if (Array.isArray(municipiosData)) {
          setMunicipios(municipiosData);
        }

        let item = null;
        if (lookupType === "id") {
          item = await getPatrimonioById(lookupValue);
        } else {
          const [requestedMunicipio, requestedLocalidad, requestedSlug] =
            JSON.parse(lookupValue);
          const items = await getPatrimonios();
          if (!isCurrentRequest) return;
          if (Array.isArray(items)) {
            item = items.find((it) => {
              const nameMatch = slugify(it.nombre) === slugify(requestedSlug);
              if (!nameMatch) return false;
              if (requestedLocalidad) {
                return (
                  slugify(getMunicipioName(it, municipiosData)) === slugify(requestedMunicipio) &&
                  slugify(getLocalidadName(it.localidad)) === slugify(requestedLocalidad)
                );
              }

              if (requestedMunicipio) {
                return slugify(getMunicipioName(it, municipiosData)) === slugify(requestedMunicipio);
              }

              return true;
            });
          }
        }
        if (!isCurrentRequest) return;

        if (!item) {
          setPatrimonioResult({ key: patrimonioLookupKey, value: null });
          return;
        }

        setPatrimonioResult({
          key: patrimonioLookupKey,
          value: normalizePatrimonioData(item),
        });
      } catch (error) {
        if (!isCurrentRequest) return;
        console.error("Error fetching patrimonio:", error);
        setPatrimonioResult({ key: patrimonioLookupKey, value: null });
      }
    };

    cargarDatos();

    return () => {
      isCurrentRequest = false;
    };
  }, [patrimonioLookupKey]);

  useEffect(() => {
    if (!patrimonio?.nombre) return;

    const municipioNombre = getMunicipioName(patrimonio, municipios);
    if (!municipioNombre) return;

    const routeBase = location.pathname.startsWith("/admin") ? "admin" : "";
    const canonicalPath = buildCanonicalPatrimonioPath(
      patrimonio,
      municipioNombre,
      routeBase,
    );

    if (location.pathname !== canonicalPath) {
      navigate(`${canonicalPath}${location.search}${location.hash}`, {
        replace: true,
        state: {
          ...location.state,
          patrimonioId: patrimonio.id,
        },
      });
    }
  }, [patrimonio, municipios, location.pathname, location.search, location.hash, location.state, navigate]);

  const cargarPatrimoniosMunicipio = async (municipioId) => {
    if (!municipioId) return;
    setSelectedLocalidad(null);
    setSelectedMunicipioId(municipioId);
    setMunicipioVisibleCount(RESULTADOS_POR_CARGA);
    setMunicipioLoading(true);
    setMunicipioPatrimonios([]);
    window.scrollTo({ top: 0, behavior: "auto" });

    try {
      const items = await getPatrimonios();
      const filtered = Array.isArray(items)
        ? items
            .filter((item) => String(item.municipioId) === String(municipioId))
            .map((item) => normalizePatrimonioData(item))
        : [];
      setMunicipioPatrimonios(filtered);
    } catch (error) {
      console.error("Error loading patrimonios de municipio:", error);
      setMunicipioPatrimonios([]);
    } finally {
      setMunicipioLoading(false);
    }
  };

  const cargarPatrimoniosLocalidad = async (localidad, municipioId) => {
    const nombreLocalidad = typeof localidad === "string" ? localidad.trim() : "";
    if (!nombreLocalidad || !municipioId) return;

    setSelectedMunicipioId(null);
    setSelectedLocalidad({ nombre: nombreLocalidad, municipioId });
    setLocalidadVisibleCount(RESULTADOS_POR_CARGA);
    setBusquedaLocalidad("");
    setCategoriaLocalidad("");
    setLocalidadLoading(true);
    setLocalidadPatrimonios([]);
    window.scrollTo({ top: 0, behavior: "auto" });

    try {
      const items = await getPatrimonios();
      const filtered = Array.isArray(items)
        ? items
            .filter(
              (item) =>
                String(item.municipioId) === String(municipioId) &&
                slugify(String(item.localidad || "")) === slugify(nombreLocalidad),
            )
            .map((item) => normalizePatrimonioData(item))
        : [];
      setLocalidadPatrimonios(filtered);
    } catch (error) {
      console.error("Error loading patrimonios de localidad:", error);
      setLocalidadPatrimonios([]);
    } finally {
      setLocalidadLoading(false);
    }
  };

  useEffect(() => {
    setMunicipioPatrimonios([]);
    setSelectedMunicipioId(null);
    setBusquedaMunicipio("");
    setCategoriaMunicipio("");
    setMunicipioVisibleCount(RESULTADOS_POR_CARGA);
    setLocalidadPatrimonios([]);
    setSelectedLocalidad(null);
    setBusquedaLocalidad("");
    setCategoriaLocalidad("");
    setLocalidadVisibleCount(RESULTADOS_POR_CARGA);
  }, [patrimonio]);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 300) {
        if (!mostrarBotonVolver) setMostrarBotonVolver(true);
        setIsScrolling(true);
        if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
        scrollTimeoutRef.current = setTimeout(() => {
          setIsScrolling(false);
        }, 2000);
      } else {
        setMostrarBotonVolver(false);
      }
    };

    window.addEventListener("scroll", handleScroll);
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, [mostrarBotonVolver]);

  const filteredMunicipioPatrimonios = useMemo(() => {
    if (!selectedMunicipioId) return [];

    return municipioPatrimonios.filter((item) => {
      const matchesSearch =
        busquedaMunicipio.trim() === ""
          ? true
          : String(item.nombre || "")
              .toLowerCase()
              .includes(busquedaMunicipio.trim().toLowerCase());

      const matchesCategory = !categoriaMunicipio
        ? true
        : normalizeCategoryKey(item.categoria) ===
          normalizeCategoryKey(categoriaMunicipio);

      return matchesSearch && matchesCategory;
    });
  }, [
    municipioPatrimonios,
    busquedaMunicipio,
    categoriaMunicipio,
    selectedMunicipioId,
  ]);

  const filteredLocalidadPatrimonios = useMemo(() => {
    if (!selectedLocalidad) return [];

    return localidadPatrimonios.filter((item) => {
      const matchesSearch =
        busquedaLocalidad.trim() === ""
          ? true
          : String(item.nombre || "")
              .toLowerCase()
              .includes(busquedaLocalidad.trim().toLowerCase());

      const matchesCategory = !categoriaLocalidad
        ? true
        : normalizeCategoryKey(item.categoria) ===
          normalizeCategoryKey(categoriaLocalidad);

      return matchesSearch && matchesCategory;
    });
  }, [
    localidadPatrimonios,
    busquedaLocalidad,
    categoriaLocalidad,
    selectedLocalidad,
  ]);

  // 2. RETORNOS CONDICIONALES / EARLY RETURNS SÓLO DESPUÉS DE LOS HOOKS
  if (patrimonio === undefined) {
    return (
      <div className="page-inner detail-page">
        <LoadingIndicator label="Cargando información..." />
      </div>
    );
  }

  if (patrimonio === null) {
    return <h2 className="heading-2">Patrimonio no encontrado</h2>;
  }

  const patrimoniosMunicipioVisibles = filteredMunicipioPatrimonios.slice(
    0,
    municipioVisibleCount,
  );
  const patrimoniosLocalidadVisibles = filteredLocalidadPatrimonios.slice(
    0,
    localidadVisibleCount,
  );

  const nombreMunicipio = getMunicipioName(patrimonio, municipios) || "Municipio";
  const localidadNombre = getLocalidadName(patrimonio.localidad);
  const tieneLocalidad =
    localidadNombre && !["null", "undefined"].includes(localidadNombre.toLowerCase());

  const adminBase = location.pathname.startsWith("/admin") ? "/admin" : "/";
  const showMunicipioDetails = Boolean(selectedMunicipioId);
  const showLocalidadDetails = Boolean(selectedLocalidad);
  const routeBase = location.pathname.startsWith("/admin") ? "/admin" : "";
  const openPatrimonioFromResults = (item, localidadContexto) => {
    const localidad = getLocalidadName(localidadContexto ?? item.localidad);
    const municipalityPath = `${routeBase}/${slugify(nombreMunicipio)}`;
    const detailPath = localidad
      ? `${municipalityPath}/${slugify(localidad)}/${slugify(item.nombre)}`
      : `${municipalityPath}/${slugify(item.nombre)}`;
    setSelectedLocalidad(null);
    setSelectedMunicipioId(null);
    navigate(detailPath, { state: { patrimonioId: item.id } });
  };

  return (
    <div className="page-inner detail-page">
      <nav className="breadcrumbs">
        <Link to={adminBase}>Inicio</Link>
        <span className="crumb-sep">›</span>
        {showLocalidadDetails ? (
          <>
            <button
              type="button"
              className="breadcrumb-link"
              onClick={() =>
                cargarPatrimoniosMunicipio(selectedLocalidad.municipioId)
              }
            >
              {nombreMunicipio}
            </button>
            <span className="crumb-sep">›</span>
            <span className="crumb-current">{selectedLocalidad.nombre}</span>
          </>
        ) : showMunicipioDetails ? (
          <span className="crumb-current">{nombreMunicipio}</span>
        ) : patrimonio && patrimonio.municipioId ? (
          <>
            <button
              type="button"
              className="breadcrumb-link"
              onClick={() => cargarPatrimoniosMunicipio(patrimonio.municipioId)}
            >
              {nombreMunicipio}
            </button>
            {tieneLocalidad && (
              <>
                <span className="crumb-sep">›</span>
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() =>
                    cargarPatrimoniosLocalidad(
                      localidadNombre,
                      patrimonio.municipioId,
                    )
                  }
                >
                  {localidadNombre}
                </button>
              </>
            )}
            <span className="crumb-sep">›</span>
            <span className="crumb-current">{patrimonio.nombre}</span>
          </>
        ) : (
          <span className="crumb-current">{patrimonio.nombre}</span>
        )}
      </nav>

      {showLocalidadDetails ? (
        <section className="municipio-details localidad-details">
          <h2 className="section-title">
            Localidad: {selectedLocalidad.nombre}
          </h2>
          <div className="catalogo-filters-section detail-location-filters-section">
            <div className="catalogo-search-box">
              <div className="filter-header">
                <span className="filter-label">Buscar patrimonio</span>
              </div>
              <div className="catalogo-search-input-wrapper">
                <input
                  type="text"
                  placeholder="Escribe el nombre..."
                  value={busquedaLocalidad}
                  onChange={(event) => {
                    setBusquedaLocalidad(event.target.value);
                    setLocalidadVisibleCount(RESULTADOS_POR_CARGA);
                  }}
                  className="catalogo-search-input"
                />
                {busquedaLocalidad && (
                  <button
                    className="catalogo-search-clear-btn"
                    onClick={() => {
                      setBusquedaLocalidad("");
                      setLocalidadVisibleCount(RESULTADOS_POR_CARGA);
                    }}
                    aria-label="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            <div className="catalogo-category-filter">
              <div className="filter-header">
                <span className="filter-label">Filtrar por categoría</span>
              </div>
              <select
                value={categoriaLocalidad}
                onChange={(event) => {
                  setCategoriaLocalidad(event.target.value);
                  setLocalidadVisibleCount(RESULTADOS_POR_CARGA);
                }}
                className="catalogo-select"
              >
                <option value="">Todas</option>
                <option value="material">Material</option>
                <option value="inmaterial">Inmaterial</option>
                <option value="natural">Natural</option>
              </select>
            </div>
          </div>

          {localidadLoading ? (
            <p className="lead">
              Cargando detalles de {selectedLocalidad.nombre}...
            </p>
          ) : filteredLocalidadPatrimonios.length === 0 ? (
            <p className="lead">
              No se encontraron patrimonios en {selectedLocalidad.nombre}.
            </p>
          ) : (
            <>
              <div className="popular-row">
                {patrimoniosLocalidadVisibles.map((item) => (
                  <PopularCard
                    key={item.id}
                    item={toPopularCardItem(item)}
                    municipio={
                      getMunicipioName(item, municipios) || nombreMunicipio
                    }
                    onSelect={() =>
                      openPatrimonioFromResults(item, selectedLocalidad.nombre)
                    }
                  />
                ))}
              </div>

              {filteredLocalidadPatrimonios.length > RESULTADOS_POR_CARGA && (
                <div className="detail-results-toggle-container">
                  <button
                    type="button"
                    className="detail-results-toggle"
                    onClick={() =>
                      toggleVisibleResults(
                        setLocalidadVisibleCount,
                        filteredLocalidadPatrimonios.length,
                      )
                    }
                  >
                    {localidadVisibleCount < filteredLocalidadPatrimonios.length
                      ? "▼ Ver más"
                      : "▲ Ver menos"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : showMunicipioDetails ? (
        <section className="municipio-details">
          <h2 className="section-title">{nombreMunicipio}</h2>
          <div className="catalogo-filters-section detail-location-filters-section">
            <div className="catalogo-search-box">
              <div className="filter-header">
                <span className="filter-label">Buscar patrimonio</span>
              </div>
              <div className="catalogo-search-input-wrapper">
                <input
                  type="text"
                  placeholder="Escribe el nombre..."
                  value={busquedaMunicipio}
                  onChange={(e) => {
                    setBusquedaMunicipio(e.target.value);
                    setMunicipioVisibleCount(RESULTADOS_POR_CARGA);
                  }}
                  className="catalogo-search-input"
                />
                {busquedaMunicipio && (
                  <button
                    className="catalogo-search-clear-btn"
                    onClick={() => {
                      setBusquedaMunicipio("");
                      setMunicipioVisibleCount(RESULTADOS_POR_CARGA);
                    }}
                    aria-label="Limpiar búsqueda"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>

            <div className="catalogo-category-filter">
              <div className="filter-header">
                <span className="filter-label">Filtrar por categoría</span>
              </div>
              <select
                value={categoriaMunicipio}
                onChange={(e) => {
                  setCategoriaMunicipio(e.target.value);
                  setMunicipioVisibleCount(RESULTADOS_POR_CARGA);
                }}
                className="catalogo-select"
              >
                <option value="">Todas</option>
                <option value="material">Material</option>
                <option value="inmaterial">Inmaterial</option>
                <option value="natural">Natural</option>
              </select>
            </div>
          </div>

          {municipioLoading ? (
            <p className="lead">Cargando detalles de {nombreMunicipio}...</p>
          ) : filteredMunicipioPatrimonios.length === 0 ? (
            <p className="lead">
              No se encontraron patrimonios en {nombreMunicipio}.
            </p>
          ) : (
            <>
              <div className="popular-row">
                {patrimoniosMunicipioVisibles.map((item) => (
                  <PopularCard
                    key={item.id}
                    item={toPopularCardItem(item)}
                    municipio={
                      getMunicipioName(item, municipios) || nombreMunicipio
                    }
                    onSelect={() => openPatrimonioFromResults(item)}
                  />
                ))}
              </div>

              {filteredMunicipioPatrimonios.length > RESULTADOS_POR_CARGA && (
                <div className="detail-results-toggle-container">
                  <button
                    type="button"
                    className="detail-results-toggle"
                    onClick={() =>
                      toggleVisibleResults(
                        setMunicipioVisibleCount,
                        filteredMunicipioPatrimonios.length,
                      )
                    }
                  >
                    {municipioVisibleCount < filteredMunicipioPatrimonios.length
                      ? "▼ Ver más"
                      : "▲ Ver menos"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <PatrimonioDetailEntry
          item={patrimonio}
          municipioNombre={nombreMunicipio}
        />
      )}

      <button
        ref={botonVolverRef}
        className={`catalogo-scroll-top ${mostrarBotonVolver ? "visible" : ""}`}
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Volver al inicio"
        title="Volver al inicio"
      >
        ↑
      </button>
    </div>
  );
}

export default Detail;
