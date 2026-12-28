// The single-file build provides compressed datasets and photos in this dictionary.
const resources = window.YIJU_ASSETS || {};
async function readData(path) {
  const packed = resources[path];
  if (!packed) {
    const response = await fetch("data/" + path + ".json");
    if (!response.ok) throw Error("无法读取 " + path);
    return response.json();
  }
  if (typeof DecompressionStream === "undefined")
    throw Error("请使用支持 gzip 解压的新版浏览器");
  const raw = atob(packed);
  const bytes = new Uint8Array(raw.length);
  for (let j = 0; j < raw.length; j++) bytes[j] = raw.charCodeAt(j);
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}
function photo(id) {
  return resources["photo" + id] || "assets/photo" + id + ".jpg";
}
async function downloadData() {
  const id = city;
  const json = await readData("cities/" + id);
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(
    new Blob([JSON.stringify(json)], { type: "application/json" }),
  );
  anchor.download = id + ".json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 2000);
}
