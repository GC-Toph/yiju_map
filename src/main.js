readCities();
$("city").onchange = (e) => {
  if (e.target.value === "new") {
    $("city").value = city;
    askCity();
  } else loadCity(e.target.value);
};
$("sort").onchange = (e) => {
  if (loading) return;
  state.sort = e.target.value;
  render();
  $("cards").scrollTop = 0;
};
try {
  $("city").value = localStorage.getItem("yiju5-city") || "sh";
} catch {}
if (!$("city").value) $("city").value = "sh";
setHeat(true);
loadCity($("city").value);
