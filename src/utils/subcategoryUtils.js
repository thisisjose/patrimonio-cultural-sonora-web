const SUBCATEGORY_LABELS = {
  "bienes-muebles": "Bien mueble",
  "bienes-inmuebles": "Bien inmueble",
};

export const getSubcategoryLabel = (subcategoria) => {
  const key = String(subcategoria || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");

  return SUBCATEGORY_LABELS[key] || subcategoria || "";
};
