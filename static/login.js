if ($("login")) $("login").onsubmit = async event => {
  event.preventDefault();
  $("message").hidden = true;
  try {
    await post("/api/login", { password: $("password").value });
    location.href = "/hazards";
  } catch (err) {
    $("message").textContent = err.message;
    $("message").hidden = false;
    $("password").select();
  }
};
