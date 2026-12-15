// --- CONFIGURACIÓN SUPABASE ---
const SUPABASE_URL = "https://apjxqtxxyctytybkkduc.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_zHSPfLOo02j4C3SIpxN7oA_m3YdnHcx";

// Cada consulta lleva el código de sesión del usuario (x-app-token): sin sesión iniciada la base de datos no responde.
const supabaseClient = window.supabase ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch: (input, init) => {
      const opts = Object.assign({}, init || {});
      const h = new Headers(opts.headers || {});
      if (currentUser && currentUser.token) h.set("x-app-token", currentUser.token);
      opts.headers = h;
      return fetch(input, opts);
    }
  }
}) : null;

let products = [];
let movements = [];
let systemUsers = [];
let appRequests = [];
let distributors = [];
let currentUser = null;
let trendChart = null;

document.addEventListener("DOMContentLoaded", () => {
  restoreSession();

  // Cerrar desplegables de búsqueda al hacer clic fuera
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#select-units-filter-search") && !e.target.closest("#select-units-filter-results")) {
      const res = document.getElementById("select-units-filter-results");
      if (res) res.classList.add("hidden");
    }
    if (!e.target.closest("#select-product-filter-search") && !e.target.closest("#select-product-filter-results")) {
      const res = document.getElementById("select-product-filter-results");
      if (res) res.classList.add("hidden");
    }
    if (!e.target.closest("#select-low-stock-filter-search") && !e.target.closest("#select-low-stock-filter-results")) {
      const res = document.getElementById("select-low-stock-filter-results");
      if (res) res.classList.add("hidden");
    }
  });
});

// SESIÓN: se guarda solo un código temporal (token), nunca la contraseña
async function restoreSession() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("inventory_user")); } catch (e) { /* ignorar */ }
  // Formato antiguo (guardaba la contraseña): se borra y se pide iniciar sesión de nuevo
  if (!saved || !saved.token) {
    localStorage.removeItem("inventory_user");
    return;
  }
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.rpc("app_whoami", { p_token: saved.token });
  if (error || !data) {
    localStorage.removeItem("inventory_user");
    return;
  }
  currentUser = data;
  localStorage.setItem("inventory_user", JSON.stringify(currentUser));
  showAppScreen();
}

// Si la sesión caducó, vuelve a la pantalla de acceso
function handleRpcError(error, prefix) {
  const msg = (error && error.message) || "Error desconocido";
  if (/sesi[oó]n expir/i.test(msg)) {
    alert("⚠️ Tu sesión expiró. Vuelve a iniciar sesión.");
    handleLogout();
    return;
  }
  alert(prefix + msg);
}

// ABRIR / CERRAR MENÚ MÓVIL
function toggleMobileMenu() {
  const sidebar = document.getElementById('sidebar-menu');
  if (sidebar) {
    sidebar.classList.toggle('-translate-x-full');
  }
}

// CÁLCULO DE IVA EN TIEMPO REAL
function updateVatPreview(priceInputId, vatDisplayId) {
  const priceVal = parseFloat(document.getElementById(priceInputId).value) || 0;
  const vatPrice = priceVal * 1.19;
  const displayElement = document.getElementById(vatDisplayId);
  if (displayElement) {
    displayElement.value = vatPrice.toFixed(2);
  }
}

// LOGIN Y SESIÓN
async function handleLogin(e) {
  e.preventDefault();
  const usernameInput = document.getElementById("login-username").value.trim();
  const passwordInput = document.getElementById("login-password").value.trim();

  if (!supabaseClient) return;

  const { data, error } = await supabaseClient.rpc("app_login", {
    p_username: usernameInput,
    p_password: passwordInput
  });

  if (error || !data) {
    alert("⚠️ Usuario o contraseña incorrectos.");
    return;
  }

  currentUser = data;
  localStorage.setItem("inventory_user", JSON.stringify(currentUser));
  document.getElementById("login-username").value = "";
  document.getElementById("login-password").value = "";
  showAppScreen();
}

function handleLogout() {
  if (supabaseClient && currentUser && currentUser.token) {
    supabaseClient.rpc("app_logout", { p_token: currentUser.token }).then(() => {}, () => {});
  }
  localStorage.removeItem("inventory_user");
  currentUser = null;
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  Object.keys(lastSig).forEach(k => delete lastSig[k]);
  document.getElementById("app-screen").classList.add("hidden");
  document.getElementById("login-screen").classList.remove("hidden");
}

async function showAppScreen() {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-screen").classList.remove("hidden");

  document.getElementById("user-display-name").innerText = `@${currentUser.username}`;
  document.getElementById("user-display-role").innerText = currentUser.role;

  applyRolePermissions();
  await fetchProducts();
  await fetchMovements();
  await fetchRequests();

  if (currentUser.role === 'admin' || currentUser.role === 'operator') {
    await fetchDistributors();
    await fetchOrders();
  }

  if (currentUser.role === 'admin') {
    await fetchUsers();
  }

  subscribeRealtime();
}

function applyRolePermissions() {
  const btnMovement = document.getElementById("btn-new-movement");
  const navUsers = document.getElementById("nav-users");
  const navDistributors = document.getElementById("nav-distributors");
  const btnAddProduct = document.getElementById("btn-add-product");
  const btnAddDist = document.getElementById("btn-add-distributor");

  if (currentUser.role === "admin" || currentUser.role === "operator") {
    if (navDistributors) navDistributors.classList.remove("hidden");
    const navOrders = document.getElementById("nav-orders"); if (navOrders) navOrders.classList.remove("hidden");
  } else {
    if (navDistributors) navDistributors.classList.add("hidden");
  }

  if (currentUser.role === "admin") {
    if (btnAddDist) btnAddDist.classList.remove("hidden");
  } else {
    if (btnAddDist) btnAddDist.classList.add("hidden");
  }

  if (currentUser.role === "viewer") {
    if (btnMovement) btnMovement.classList.add("hidden");
  } else {
    if (btnMovement) btnMovement.classList.remove("hidden");
  }

  if (currentUser.role === "admin") {
    if (navUsers) navUsers.classList.remove("hidden");
    if (btnAddProduct) btnAddProduct.classList.remove("hidden");
  } else {
    if (navUsers) navUsers.classList.add("hidden");
    if (btnAddProduct) btnAddProduct.classList.add("hidden");
  }
}

// CAMBIO DE CONTRASEÑA
function openChangePasswordModal() {
  document.getElementById("pass-current").value = "";
  document.getElementById("pass-new").value = "";
  document.getElementById("pass-confirm").value = "";
  document.getElementById("change-password-modal").classList.remove("hidden");
}

function closeChangePasswordModal() {
  document.getElementById("change-password-modal").classList.add("hidden");
}

async function saveNewPassword() {
  const currentPass = document.getElementById("pass-current").value.trim();
  const newPass = document.getElementById("pass-new").value.trim();
  const confirmPass = document.getElementById("pass-confirm").value.trim();

  if (!currentPass) {
    alert("⚠️ Escribe tu contraseña actual.");
    return;
  }

  if (newPass.length < 6) {
    alert("⚠️ La nueva contraseña debe tener al menos 6 caracteres.");
    return;
  }

  if (newPass !== confirmPass) {
    alert("⚠️ Las nuevas contraseñas no coinciden.");
    return;
  }

  const { error } = await supabaseClient.rpc("app_change_password", {
    p_token: currentUser.token,
    p_current: currentPass,
    p_new: newPass
  });

  if (error) {
    handleRpcError(error, "⚠️ ");
    return;
  }

  alert("✅ ¡Contraseña actualizada con éxito!");
  closeChangePasswordModal();
}

// ACTUALIZACIÓN AUTOMÁTICA (cada 10 s mientras la pestaña está abierta)
let pollTimer = null;
const lastSig = {};
function unchanged(key, data) {
  const s = JSON.stringify(data);
  if (lastSig[key] === s) return true;
  lastSig[key] = s;
  return false;
}
async function pollOnce() {
  if (!supabaseClient || !currentUser || document.hidden) return;
  const { data, error } = await supabaseClient.rpc("app_whoami", { p_token: currentUser.token });
  if (!error && !data) { handleRpcError({ message: "sesión expiró" }); return; }
  if (error) return; // sin internet: se reintenta
  await Promise.all([
    fetchProducts(), fetchMovements(), fetchRequests(),
    (currentUser.role === "admin" || currentUser.role === "operator") ? fetchDistributors() : null,
    (currentUser.role === "admin" || currentUser.role === "operator") ? fetchOrders() : null
  ]);
}
function subscribeRealtime() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(pollOnce, 10000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollOnce(); });
}

// OBTENER DATOS
// Catálogo de origen de cada producto (columna "source" de Supabase; si no existe, se deduce del prefijo del código).
const CATALOGOS = { "LM-": "Lista Mayorista", "AG-": "AGROFER", "MT-": "MAITEC", "RC-": "Rayos de café" };
const CAT_PROPIOS = ["Lista Mayorista","AGROFER","MAITEC","Rayos de café","Fabriempaques"];
const catLabel = (n) => n === "Sin catálogo" ? n : (CAT_PROPIOS.includes(n) ? "Catálogo " + n : "Catálogo de " + n);
function catalogOf(p) {
  if (p && p.source) return p.source;
  const code = String((p && p.code) || "").toUpperCase();
  for (const k in CATALOGOS) if (code.startsWith(k)) return CATALOGOS[k];
  return "Sin catálogo";
}
function catalogBadge(name) {
  const colors = { "Lista Mayorista": "bg-sky-500/15 text-sky-300 border-sky-500/30", "AGROFER": "bg-emerald-500/15 text-emerald-300 border-emerald-500/30", "MAITEC": "bg-amber-500/15 text-amber-300 border-amber-500/30", "Rayos de café": "bg-rose-500/15 text-rose-300 border-rose-500/30", "Fabriempaques": "bg-violet-500/15 text-violet-300 border-violet-500/30" };
  const c = colors[name] || "bg-slate-500/15 text-slate-300 border-slate-500/30";
  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${c}">${catLabel(name)}</span>`;
}

// Pinta filas en bloque (una sola inserción) en vez de reescribir la tabla fila por fila: evita que el móvil se cuelgue con muchos productos.
function bufAppend(el, html) {
  (el.__buf = el.__buf || []).push(html);
  if (el.__sch) return;
  el.__sch = true;
  Promise.resolve().then(() => { el.insertAdjacentHTML('beforeend', el.__buf.join('')); el.__buf = []; el.__sch = false; });
}
// Trae TODAS las filas de una tabla (Supabase entrega máx. 1000 por consulta): se piden por páginas.
async function fetchAllRows(table, orderCol, asc) {
  let all = [];
  for (let from = 0; from < 100000; from += 1000) {
    const r = await supabaseClient.from(table).select("*").order(orderCol, { ascending: asc }).range(from, from + 999);
    if (r.error) return { data: null, error: r.error };
    all = all.concat(r.data || []);
    if (!r.data || r.data.length < 1000) break;
  }
  return { data: all, error: null };
}
function showDataError(msg) {
  let b = document.getElementById("data-error");
  if (!msg) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement("div"); b.id = "data-error"; b.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:99;background:#7f1d1d;color:#fff;padding:10px 14px;border-radius:12px;font-size:13px"; document.body.appendChild(b); }
  b.textContent = msg;
}

async function fetchProducts() {
  if (!supabaseClient) return;
  const { data, error } = await fetchAllRows("products", "id", true);
  if (error) { showDataError("No se pudieron cargar los productos: " + (error.message || error)); console.error(error); return; }
  showDataError("");
  if (data && !unchanged("products", data)) {
    products = data.map(p => ({
      ...p,
      // Si el campo viene como PRODUCTOS o productos lo asigna a name automáticamente
      name: p.name || p.PRODUCTOS || p.productos || ''
    }));
    renderDashboard();
    renderProducts();
  }
}

async function fetchMovements() {
  if (!supabaseClient) return;
  const { data, error } = await fetchAllRows("movements", "created_at", false);
  if (!error && data && !unchanged("movements", data)) {
    movements = data;
    renderMovements();
    renderChart();
  }
}

async function fetchUsers() {
  if (!supabaseClient) return;
  if (!currentUser || currentUser.role !== 'admin') return;
  const { data, error } = await supabaseClient.rpc("app_list_users", { p_token: currentUser.token });
  if (error) {
    handleRpcError(error, "Error al cargar usuarios: ");
    return;
  }
  if (data) {
    systemUsers = data;
    renderUsers();
  }
}

// CAMBIAR ROL DE USUARIO
async function changeUserRole(userId, newRole) {
  if (!currentUser || currentUser.role !== 'admin') return;

  const targetUser = systemUsers.find(u => u.id === userId);
  if (!targetUser) return;

  if (targetUser.role === 'admin') {
    alert("⚠️ No se puede modificar el rol del administrador principal.");
    await fetchUsers();
    return;
  }

  const { error } = await supabaseClient.rpc("app_set_role", {
    p_token: currentUser.token,
    p_id: userId,
    p_role: newRole
  });

  if (error) {
    handleRpcError(error, "Error al cambiar el rol: ");
    await fetchUsers();
    return;
  }

  alert(`✅ Rol de @${targetUser.username} cambiado a ${newRole.toUpperCase()}.`);
  await fetchUsers();
}

function renderUsers() {
  const tbody = document.getElementById("users-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  systemUsers.forEach(u => {
    const isAdmin = u.role === 'admin';

    bufAppend(tbody, `
      <tr class="hover:bg-slate-900 transition">
        <td class="p-4 font-bold text-white">@${u.username}</td>
        <td class="p-4">
          ${isAdmin ? `
            <span class="px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
              ADMIN
            </span>
          ` : `
            <select onchange="changeUserRole(${u.id}, this.value)" class="bg-slate-900 border border-slate-700 text-xs text-amber-400 font-bold rounded-lg px-2.5 py-1 focus:outline-none focus:border-amber-500 cursor-pointer">
              <option value="operator" ${u.role === 'operator' ? 'selected' : ''}>👷 OPERATOR</option>
              <option value="viewer" ${u.role === 'viewer' ? 'selected' : ''}>👁️ VIEWER</option>
            </select>
          `}
        </td>
        <td class="p-4 text-xs text-slate-400">${new Date(u.created_at).toLocaleDateString()}</td>
        <td class="p-4">
          ${!isAdmin ? `<button onclick="deleteUser(${u.id})" class="text-rose-400 hover:text-rose-300 text-xs font-semibold"><i class="fa-solid fa-trash mr-1"></i> Eliminar</button>` : '<span class="text-xs text-slate-600">Principal</span>'}
        </td>
      </tr>
    `);
  });
}

async function handleCreateUser(e) {
  e.preventDefault();
  if (currentUser.role !== 'admin') return;

  const username = document.getElementById("new-username").value.trim();
  const password = document.getElementById("new-password").value.trim();
  const role = document.getElementById("new-role").value;

  if (password.length < 6) {
    alert("⚠️ La contraseña debe tener al menos 6 caracteres.");
    return;
  }

  const { error } = await supabaseClient.rpc("app_create_user", {
    p_token: currentUser.token,
    p_username: username,
    p_password: password,
    p_role: role
  });

  if (error) {
    handleRpcError(error, "Error al crear usuario: ");
    return;
  }

  alert(`✅ Usuario @${username} creado con éxito.`);
  document.getElementById("new-username").value = "";
  document.getElementById("new-password").value = "";
  await fetchUsers();
}

async function deleteUser(userId) {
  if (currentUser.role !== 'admin') return;
  if (!confirm("¿Seguro que deseas eliminar este usuario?")) return;

  const { error } = await supabaseClient.rpc("app_delete_user", {
    p_token: currentUser.token,
    p_id: userId
  });
  if (error) {
    handleRpcError(error, "Error al eliminar el usuario: ");
    return;
  }
  await fetchUsers();
}

// CONTACTOS / DISTRIBUIDORES
async function fetchDistributors() {
  if (!supabaseClient) return;
  const { data, error } = await supabaseClient.from("distributors").select("*").order("id", { ascending: true });
  if (!error && data && !unchanged("distributors", data)) {
    distributors = data;
    renderDistributors();
  }
}

function applyDistributorFilters() {
  const query = document.getElementById("dist-filter-search").value.toLowerCase().trim();
  const categoryFilter = document.getElementById("dist-filter-category").value;
  const municipalityFilter = document.getElementById("dist-filter-municipality").value.toLowerCase().trim();

  const filtered = distributors.filter(d => {
    const matchesQuery = !query || 
      (d.name && d.name.toLowerCase().includes(query)) || 
      (d.phone && d.phone.toLowerCase().includes(query)) ||
      (d.email && d.email.toLowerCase().includes(query)) ||
      (d.notes && d.notes.toLowerCase().includes(query));

    const matchesCategory = (categoryFilter === 'ALL') || (d.category === categoryFilter);
    const matchesMunicipality = !municipalityFilter || (d.municipality && d.municipality.toLowerCase().includes(municipalityFilter));

    return matchesQuery && matchesCategory && matchesMunicipality;
  });

  renderDistributors(filtered);
}

function renderDistributors(customList = null) {
  const list = customList || distributors;
  const tbody = document.getElementById("distributors-table-body");
  if (!tbody) return;
  tbody.innerHTML = "";

  const isAdmin = currentUser && currentUser.role === 'admin';

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-slate-500">No se encontraron contactos.</td></tr>`;
    return;
  }

  list.forEach(d => {
    let catClass = 'bg-amber-500/20 text-amber-400 border-amber-500/30';
    if (d.category === 'ENVÍOS') catClass = 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
    if (d.category === 'CONTADURÍA') catClass = 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30';

    const cleanPhone = d.phone ? d.phone.replace(/[^0-9]/g, '') : '';

    bufAppend(tbody, `
      <tr class="hover:bg-slate-900 transition border-b border-slate-800/50">
        <td class="p-4">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold border ${catClass}">
            ${d.category || 'PROVEEDORES'}
          </span>
        </td>
        <td class="p-4 font-bold text-white">${d.name}</td>
        <td class="p-4 font-mono text-xs">
          ${d.phone ? `
            <div class="flex items-center gap-2">
              <span class="text-amber-400 font-semibold">${d.phone}</span>
              <a href="https://wa.me/${cleanPhone}" target="_blank" title="Abrir WhatsApp" class="text-emerald-400 hover:text-emerald-300">
                <i class="fa-brands fa-whatsapp text-sm"></i>
              </a>
            </div>
          ` : '<span class="text-slate-600">-</span>'}
        </td>
        <td class="p-4 text-slate-300">${d.municipality || '-'}</td>
        <td class="p-4 text-xs text-slate-400">${d.notes || d.email || '-'}</td>
        <td class="p-4 flex gap-3">
          ${isAdmin ? `
            <button onclick="openEditDistributorModal(${d.id})" class="text-amber-400 hover:text-amber-300 text-xs font-semibold"><i class="fa-solid fa-pen"></i> Editar</button>
            <button onclick="deleteDistributor(${d.id})" class="text-rose-400 hover:text-rose-300 text-xs font-semibold"><i class="fa-solid fa-trash"></i> Eliminar</button>
          ` : '<span class="text-xs text-slate-600">Solo lectura</span>'}
        </td>
      </tr>
    `);
  });
}

function openAddDistributorModal() {
  if (!currentUser || currentUser.role !== 'admin') return;
  document.getElementById("dist-modal-title").innerText = "Añadir Contacto";
  document.getElementById("dist-id").value = "";
  document.getElementById("dist-category").value = "PROVEEDORES";
  document.getElementById("dist-name").value = "";
  document.getElementById("dist-phone").value = "";
  document.getElementById("dist-municipality").value = "";
  document.getElementById("dist-notes").value = "";

  document.getElementById("distributor-modal").classList.remove("hidden");
}

function openEditDistributorModal(distId) {
  if (!currentUser || currentUser.role !== 'admin') return;
  const d = distributors.find(item => item.id === distId);
  if (!d) return;

  document.getElementById("dist-modal-title").innerText = "Editar Contacto";
  document.getElementById("dist-id").value = d.id;
  document.getElementById("dist-category").value = d.category || "PROVEEDORES";
  document.getElementById("dist-name").value = d.name;
  document.getElementById("dist-phone").value = d.phone || "";
  document.getElementById("dist-municipality").value = d.municipality || "";
  document.getElementById("dist-notes").value = d.notes || d.email || "";

  document.getElementById("distributor-modal").classList.remove("hidden");
}

function closeDistributorModal() {
  document.getElementById("distributor-modal").classList.add("hidden");
}

async function saveDistributor() {
  if (!supabaseClient || currentUser.role !== 'admin') return;

  const id = document.getElementById("dist-id").value;
  const category = document.getElementById("dist-category").value;
  const name = document.getElementById("dist-name").value.trim();
  const phone = document.getElementById("dist-phone").value.trim();
  const municipality = document.getElementById("dist-municipality").value.trim();
  const notes = document.getElementById("dist-notes").value.trim();

  if (!name) {
    alert("⚠️ El nombre del contacto es obligatorio.");
    return;
  }

  if (id) {
    const { error } = await supabaseClient
      .from("distributors")
      .update({ category, name, phone, municipality, notes })
      .eq("id", parseInt(id));

    if (error) {
      alert("Error al actualizar contacto: " + error.message);
      return;
    }
  } else {
    const { error } = await supabaseClient
      .from("distributors")
      .insert([{ category, name, phone, municipality, notes }]);

    if (error) {
      alert("Error al guardar contacto: " + error.message);
      return;
    }
  }

  closeDistributorModal();
  await fetchDistributors();
}

async function deleteDistributor(distId) {
  if (!currentUser || currentUser.role !== 'admin') return;

  if (!confirm("¿Seguro que deseas eliminar este contacto?")) return;

  const { error } = await supabaseClient.from("distributors").delete().eq("id", distId);
  if (error) {
    alert("Error al eliminar contacto: " + error.message);
    return;
  }

  await fetchDistributors();
}

// DESPLEGABLES CON BUSCADOR EN TARJETAS
function filterUnitsProducts(showAll = false) {
  const input = document.getElementById("select-units-filter-search");
  const resultsDiv = document.getElementById("select-units-filter-results");
  const query = showAll ? "" : input.value.toLowerCase().trim();

  let html = `
    <div onclick="selectUnitsProduct('all', '📦 Todas las unidades (Total)')" class="p-2.5 text-xs text-slate-200 hover:bg-indigo-600 hover:text-white cursor-pointer transition">
      📦 Todas las unidades (Total)
    </div>
  `;

  const filtered = query ? products.filter(p => 
    (p.name && p.name.toLowerCase().includes(query)) || 
    (p.code && p.code.toLowerCase().includes(query)) ||
    catLabel(catalogOf(p)).toLowerCase().includes(query)
  ) : products;

  filtered.forEach(p => {
    html += `
      <div onclick="selectUnitsProduct(${p.id}, '${p.code ? p.code + ' - ' : ''}${p.name.replace(/'/g, "\\'")}')" class="p-2.5 text-xs text-slate-200 hover:bg-indigo-600 hover:text-white cursor-pointer transition truncate">
        ${p.code ? '<strong>' + p.code + '</strong> - ' : ''}${p.name}
      </div>
    `;
  });

  resultsDiv.innerHTML = html;
  resultsDiv.classList.remove("hidden");
}

function selectUnitsProduct(id, label) {
  document.getElementById("select-units-filter-search").value = label;
  document.getElementById("select-units-filter-id").value = id;
  document.getElementById("select-units-filter-results").classList.add("hidden");
  updateProductUnitsFilter();
}

function updateProductUnitsFilter() {
  const selectedId = document.getElementById('select-units-filter-id').value;
  const statUnits = document.getElementById('stat-total-units');

  if (selectedId === 'all') {
    const totalUnits = products.reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
    statUnits.innerText = totalUnits.toLocaleString();
  } else {
    const p = products.find(prod => prod.id === parseInt(selectedId));
    if (p) {
      statUnits.innerText = (Number(p.stock) || 0).toLocaleString();
    }
  }
}

function filterValuationProducts(showAll = false) {
  const input = document.getElementById("select-product-filter-search");
  const resultsDiv = document.getElementById("select-product-filter-results");
  const query = showAll ? "" : input.value.toLowerCase().trim();

  let html = `
    <div onclick="selectValuationProduct('all', '📦 Todos los productos (Total)')" class="p-2.5 text-xs text-slate-200 hover:bg-emerald-600 hover:text-white cursor-pointer transition">
      📦 Todos los productos (Total)
    </div>
  `;

  const filtered = query ? products.filter(p => 
    (p.name && p.name.toLowerCase().includes(query)) || 
    (p.code && p.code.toLowerCase().includes(query))
  ) : products;

  filtered.forEach(p => {
    html += `
      <div onclick="selectValuationProduct(${p.id}, '${p.code ? p.code + ' - ' : ''}${p.name.replace(/'/g, "\\'")}')" class="p-2.5 text-xs text-slate-200 hover:bg-emerald-600 hover:text-white cursor-pointer transition truncate">
        ${p.code ? '<strong>' + p.code + '</strong> - ' : ''}${p.name}
      </div>
    `;
  });

  resultsDiv.innerHTML = html;
  resultsDiv.classList.remove("hidden");
}

function selectValuationProduct(id, label) {
  document.getElementById("select-product-filter-search").value = label;
  document.getElementById("select-product-filter-id").value = id;
  document.getElementById("select-product-filter-results").classList.add("hidden");
  updateProductValueFilter();
}

function filterLowStockProducts(showAll = false) {
  const input = document.getElementById("select-low-stock-filter-search");
  const resultsDiv = document.getElementById("select-low-stock-filter-results");
  const query = showAll ? "" : input.value.toLowerCase().trim();
  const lowStockItems = products.filter(p => (Number(p.stock) || 0) <= (Number(p.min_stock) || 5));

  let html = `
    <div onclick="selectLowStockProduct('all', '⚠️ Mostrar todos los críticos (${lowStockItems.length})')" class="p-2.5 text-xs text-slate-200 hover:bg-rose-600 hover:text-white cursor-pointer transition">
      ⚠️ Mostrar todos los críticos (${lowStockItems.length})
    </div>
  `;

  const filtered = query ? lowStockItems.filter(p => 
    (p.name && p.name.toLowerCase().includes(query)) || 
    (p.code && p.code.toLowerCase().includes(query))
  ) : lowStockItems;

  filtered.forEach(p => {
    html += `
      <div onclick="selectLowStockProduct(${p.id}, '${p.name.replace(/'/g, "\\'")} (${p.stock} un.)')" class="p-2.5 text-xs text-slate-200 hover:bg-rose-600 hover:text-white cursor-pointer transition truncate">
        ${p.name} <span class="font-bold text-rose-400">(${p.stock} un.)</span>
      </div>
    `;
  });

  resultsDiv.innerHTML = html;
  resultsDiv.classList.remove("hidden");
}

function selectLowStockProduct(id, label) {
  document.getElementById("select-low-stock-filter-search").value = label;
  document.getElementById("select-low-stock-filter-id").value = id;
  document.getElementById("select-low-stock-filter-results").classList.add("hidden");
  previewLowStockItem();
}

function previewLowStockItem() {
  const selectedId = document.getElementById('select-low-stock-filter-id').value;
  const statLowStock = document.getElementById('stat-low-stock');

  if (selectedId === 'all') {
    const totalLow = products.filter(p => (Number(p.stock) || 0) <= (Number(p.min_stock) || 5)).length;
    statLowStock.innerText = totalLow;
  } else {
    const p = products.find(prod => prod.id === parseInt(selectedId));
    if (p) {
      statLowStock.innerText = `${p.stock} un.`;
    }
  }
}

function updateProductValueFilter() {
  const selectedId = document.getElementById('select-product-filter-id').value;
  const chartTitle = document.getElementById('chart-title');

  let displayValue = 0;

  if (selectedId === 'all') {
    displayValue = products.reduce((acc, p) => acc + ((Number(p.stock) || 0) * (Number(p.purchase_price) || 0)), 0);
    if (chartTitle) chartTitle.innerText = "Evolución del Valor del Inventario (Total)";
  } else {
    const p = products.find(prod => prod.id === parseInt(selectedId));
    if (p) {
      displayValue = (Number(p.stock) || 0) * (Number(p.purchase_price) || 0);
      if (chartTitle) chartTitle.innerText = `Evolución del Valor: ${p.name}`;
    }
  }

  document.getElementById('stat-total-value').innerText = "$" + displayValue.toLocaleString();
  renderChart();
}

// HISTORIAL Y FILTROS
function applyMovementFilters() {
  const query = document.getElementById("mov-filter-search").value.toLowerCase().trim();
  const typeFilter = document.getElementById("mov-filter-type").value;
  const startDate = document.getElementById("mov-filter-date-start").value;
  const endDate = document.getElementById("mov-filter-date-end").value;

  const filtered = movements.filter(m => {
    const matchesQuery = !query || 
      (m.product_name && m.product_name.toLowerCase().includes(query)) || 
      (m.user_role && m.user_role.toLowerCase().includes(query)) ||
      (m.comment && m.comment.toLowerCase().includes(query));

    const matchesType = (typeFilter === 'ALL') || (m.type === typeFilter);

    const mDate = new Date(m.created_at).toISOString().split('T')[0];
    const matchesStartDate = !startDate || (mDate >= startDate);
    const matchesEndDate = !endDate || (mDate <= endDate);

    return matchesQuery && matchesType && matchesStartDate && matchesEndDate;
  });

  renderMovements(filtered);
}

function renderMovements(customList = null) {
  const list = customList || movements;
  const tbody = document.getElementById('movements-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  const isAdmin = currentUser && currentUser.role === 'admin';

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-4 text-center text-slate-500">No se encontraron movimientos.</td></tr>`;
    return;
  }

  list.forEach(m => {
    const formattedDate = new Date(m.created_at).toLocaleString();
    bufAppend(tbody, `
      <tr class="hover:bg-slate-900 transition border-b border-slate-800/50">
        <td class="p-4 text-xs text-slate-400">${formattedDate}</td>
        <td class="p-4">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${m.type === 'IN' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}">
            ${m.type === 'IN' ? 'ENTRADA (+)' : 'SALIDA (-)'}
          </span>
        </td>
        <td class="p-4 font-medium text-white">${m.product_name}</td>
        <td class="p-4 font-bold">${m.qty}</td>
        <td class="p-4 text-slate-300 italic">${m.comment}</td>
        <td class="p-4 text-xs text-indigo-400 font-semibold">${m.user_role}</td>
        <td class="p-4">
          ${isAdmin ? `<button onclick="deleteMovement(${m.id})" class="text-rose-400 hover:text-rose-300 text-xs font-semibold"><i class="fa-solid fa-trash mr-1"></i> Borrar</button>` : '<span class="text-xs text-slate-600">-</span>'}
        </td>
      </tr>
    `);
  });
}

// PETICIONES Y SUGERENCIAS
async function fetchRequests() {
  if (!supabaseClient) return;
  let query = supabaseClient.from("requests").select("*").order("created_at", { ascending: false });

  if (currentUser && currentUser.role !== 'admin') {
    query = query.eq("username", currentUser.username);
  }

  const { data, error } = await query;
  if (!error && data && !unchanged("requests", data)) {
    appRequests = data;
    renderRequests();
  }
}

function filterRequestsList() {
  const query = document.getElementById("search-requests-input").value.toLowerCase().trim();
  const filtered = appRequests.filter(r => 
    (r.request_text && r.request_text.toLowerCase().includes(query)) ||
    (r.username && r.username.toLowerCase().includes(query)) ||
    (r.status && r.status.toLowerCase().includes(query))
  );
  renderRequests(filtered);
}

async function handleSendRequest(e) {
  e.preventDefault();
  const requestInput = document.getElementById("request-input");
  const text = requestInput.value.trim();

  if (!text) return;

  const { error } = await supabaseClient.from("requests").insert([
    {
      username: currentUser.username,
      request_text: text,
      status: "En proceso"
    }
  ]);

  if (error) {
    alert("Error al enviar petición: " + error.message);
    return;
  }

  alert("✅ Petición enviada correctamente.");
  requestInput.value = "";
  await fetchRequests();
}

async function toggleRequestStatus(requestId, currentStatus) {
  if (!currentUser || currentUser.role !== 'admin') return;

  const newStatus = currentStatus === 'Hecha' ? 'En proceso' : 'Hecha';

  const { error } = await supabaseClient
    .from("requests")
    .update({ status: newStatus })
    .eq("id", requestId);

  if (error) {
    alert("Error al actualizar el estado: " + error.message);
    return;
  }

  await fetchRequests();
}

async function deleteRequest(requestId) {
  if (!currentUser || currentUser.role !== 'admin') return;

  if (!confirm("¿Seguro que deseas eliminar esta petición?")) return;

  const { error } = await supabaseClient
    .from("requests")
    .delete()
    .eq("id", requestId);

  if (error) {
    alert("Error al eliminar petición: " + error.message);
    return;
  }

  await fetchRequests();
}

function renderRequests(customList = null) {
  const list = customList || appRequests;
  const tbody = document.getElementById("requests-table-body");
  const title = document.getElementById("requests-list-title");
  if (!tbody) return;

  tbody.innerHTML = "";

  const isAdmin = currentUser && currentUser.role === 'admin';

  if (title) {
    title.innerText = isAdmin ? "Todas las Peticiones de los Usuarios" : "Mis Peticiones Enviadas";
  }

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-slate-500">No se encontraron peticiones.</td></tr>`;
    return;
  }

  list.forEach(req => {
    const isDone = req.status === 'Hecha';
    const dateStr = new Date(req.created_at).toLocaleDateString();

    bufAppend(tbody, `
      <tr class="hover:bg-slate-900 transition border-b border-slate-800/50">
        <td class="p-4 text-xs text-slate-400">${dateStr}</td>
        <td class="p-4 font-bold text-white">@${req.username}</td>
        <td class="p-4 text-slate-200">${req.request_text}</td>
        <td class="p-4">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${isDone ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'}">
            ${isDone ? '✅ Hecha' : '⏳ En proceso'}
          </span>
        </td>
        <td class="p-4 flex gap-2">
          ${isAdmin ? `
            <button onclick="toggleRequestStatus(${req.id}, '${req.status}')" class="px-3 py-1 rounded-lg text-xs font-semibold ${isDone ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-emerald-600 hover:bg-emerald-500 text-white'}">
              ${isDone ? 'Marcar En proceso' : 'Marcar Hecha'}
            </button>
            <button onclick="deleteRequest(${req.id})" class="text-rose-400 hover:text-rose-300 text-xs font-semibold p-1">
              <i class="fa-solid fa-trash"></i>
            </button>
          ` : '<span class="text-xs text-slate-600">-</span>'}
        </td>
      </tr>
    `);
  });
}

// MODAL STOCK BAJO
function openLowStockModal() {
  const modal = document.getElementById('low-stock-modal');
  const tbody = document.getElementById('low-stock-modal-body');
  if (!modal || !tbody) return;

  const lowStockItems = products.filter(p => (Number(p.stock) || 0) <= (Number(p.min_stock) || 5));

  tbody.innerHTML = '';

  if (lowStockItems.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-slate-500">No hay productos en estado crítico.</td></tr>`;
  } else {
    const isAdmin = currentUser && currentUser.role === 'admin';

    lowStockItems.forEach(p => {
      bufAppend(tbody, `
        <tr class="hover:bg-slate-900 transition border-b border-slate-800/50">
          <td class="p-3 font-mono text-indigo-400 font-semibold">${p.code || ''}</td>
          <td class="p-3 font-medium text-white">${p.name}</td>
          <td class="p-3 text-rose-400 font-bold">${p.stock} un.</td>
          <td class="p-3 text-slate-400">${p.min_stock || 5} un.</td>
          <td class="p-3">
            ${isAdmin ? `<button onclick="closeLowStockModal(); openMovementModalWithProduct(${p.id});" class="bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-1 rounded-lg text-xs font-semibold">Reponer</button>` : '<span class="text-xs text-slate-600">-</span>'}
          </td>
        </tr>
    `);
    });
  }

  modal.classList.remove('hidden');
}

function closeLowStockModal() {
  document.getElementById('low-stock-modal').classList.add('hidden');
}

// ELIMINAR REGISTRO DE HISTORIAL
async function deleteMovement(movementId) {
  if (!currentUser || currentUser.role !== 'admin') return;

  if (!confirm("¿Seguro que deseas eliminar este registro del historial?")) {
    return;
  }

  const { error } = await supabaseClient
    .from('movements')
    .delete()
    .eq('id', movementId);

  if (error) {
    alert("Error al borrar el registro del historial: " + error.message);
    return;
  }

  await fetchMovements();
}

// NAVEGACIÓN TAB
function switchTab(tabName) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
  const targetTab = document.getElementById(`tab-${tabName}`);
  if (targetTab) targetTab.classList.remove('hidden');

  document.querySelectorAll('nav button').forEach(el => el.classList.remove('active-nav'));
  const targetNav = document.getElementById(`nav-${tabName}`);
  if (targetNav) targetNav.classList.add('active-nav');

  // Título y subtítulo según la pestaña
  const heads = {
    dashboard: ['Panel principal', 'Estado general y movimientos en tiempo real'],
    inventory: ['Productos', 'Stock, precios y ediciones'],
    movements: ['Historial', 'Entradas y salidas registradas'],
    distributors: ['Contactos', 'Proveedores, envíos y contaduría'],
    orders: ['Pedidos', 'Compras hechas en la tienda web'],
    requests: ['Peticiones', 'Solicitudes y sugerencias del equipo'],
    users: ['Usuarios', 'Accesos y permisos']
  };
  if (heads[tabName]) {
    const t = document.getElementById('page-title');
    const st = document.getElementById('page-subtitle');
    if (t) t.innerText = heads[tabName][0];
    if (st) st.innerText = heads[tabName][1];
  }

  // Cerrar el menú si estamos en un teléfono
  const sidebar = document.getElementById('sidebar-menu');
  if (sidebar && window.innerWidth < 768) {
    sidebar.classList.add('-translate-x-full');
  }
}

function renderDashboard() {
  const totalProducts = products.length;
  const lowStock = products.filter(p => (Number(p.stock) || 0) <= (Number(p.min_stock) || 5)).length;

  document.getElementById('stat-total-products').innerText = totalProducts;
  document.getElementById('stat-low-stock').innerText = lowStock;
  document.getElementById('total-count-badge').innerText = totalProducts;

  updateProductUnitsFilter();
  updateProductValueFilter();
  previewLowStockItem();
}

// RENDER DEL GRÁFICO DE EVOLUCIÓN
function renderChart() {
  const canvas = document.getElementById('valueTrendChart');
  if (!canvas) return;

  const selectedId = document.getElementById('select-product-filter-id') ? document.getElementById('select-product-filter-id').value : 'all';

  let currentValue = 0;
  if (selectedId === 'all') {
    currentValue = products.reduce((acc, p) => acc + ((Number(p.stock) || 0) * (Number(p.purchase_price) || 0)), 0);
  } else {
    const p = products.find(prod => prod.id === parseInt(selectedId));
    if (p) currentValue = (Number(p.stock) || 0) * (Number(p.purchase_price) || 0);
  }

  const now = new Date();
  const labels = ["Hoy (" + now.toLocaleDateString() + ")"];
  const values = [currentValue];

  for (let i = 1; i <= 4; i++) {
    const futureDate = new Date();
    futureDate.setDate(now.getDate() + (i * 7));
    labels.push("Semana " + i + " (" + futureDate.toLocaleDateString() + ")");
    values.push(currentValue);
  }

  if (trendChart) {
    trendChart.destroy();
  }

  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, 'rgba(16, 185, 129, 0.4)');
  gradient.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

  trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [{
        label: 'Valor ($)',
        data: values,
        borderColor: '#10b981',
        borderWidth: 3,
        fill: true,
        backgroundColor: gradient,
        tension: 0.4,
        pointBackgroundColor: '#10b981',
        pointRadius: 5,
        pointHoverRadius: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: function(context) {
              return ' Valor: $' + context.raw.toLocaleString();
            }
          }
        }
      },
      scales: {
        x: {
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: { color: '#94a3b8', font: { size: 11 } }
        },
        y: {
          grid: { color: 'rgba(255, 255, 255, 0.05)' },
          ticks: {
            color: '#94a3b8',
            font: { size: 11 },
            callback: function(val) {
              return '$' + val.toLocaleString();
            }
          }
        }
      }
    }
  });
}

// RENDER TABLA PRODUCTOS (Resistente a errores)
// RENDER TABLA PRODUCTOS
let prodLimit = 150;
function renderProducts(filteredList = null) {
  window.__lastProdList = filteredList;
  const list = filteredList || products;
  const tbody = document.getElementById('inventory-table-body');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (list.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="p-4 text-center text-slate-500">No se encontraron productos.</td></tr>`;
    return;
  }

  list.slice(0, prodLimit).forEach(p => {
    const stock = Number(p.stock) || 0;
    const minStock = Number(p.min_stock) || 5;
    const canMove = currentUser && (currentUser.role === 'admin' || currentUser.role === 'operator');
    const isAdmin = currentUser && currentUser.role === 'admin';

    const salePrice = Number(p.sale_price) || 0;
    const salePriceVat = salePrice * 1.19;

    bufAppend(tbody, `
      <tr class="hover:bg-slate-900 transition border-b border-slate-800/50">
        <td class="p-4 font-mono text-indigo-400 font-semibold">${p.code || ''}</td>
        <!-- Nombre tomado directamente del campo name / PRODUCTOS de la BD -->
        <td class="p-4 font-medium text-white">${p.name || ''}</td>
        <td class="p-4">${catalogBadge(catalogOf(p))}</td>
        <td class="p-4">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${stock <= minStock ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'}">
            ${stock} unidades
          </span>
        </td>
        <td class="p-4">$${Number(p.purchase_price || 0).toLocaleString()}</td>
        <td class="p-4 font-semibold text-amber-400">$${salePrice.toLocaleString()}</td>
        <td class="p-4 font-bold text-emerald-400">$${salePriceVat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        <td class="p-4 flex gap-3">
          ${canMove ? `<button onclick="openMovementModalWithProduct(${p.id})" class="text-indigo-400 hover:text-indigo-300 text-xs font-semibold">Mover Stock</button>` : ''}
          ${isAdmin ? `<button onclick="openEditProductModal(${p.id})" class="text-amber-400 hover:text-amber-300 text-xs font-semibold"><i class="fa-solid fa-pen"></i> Editar</button>` : ''}
          ${!canMove && !isAdmin ? '<span class="text-xs text-slate-600">Solo lectura</span>' : ''}
        </td>
      </tr>
    `);
  });
  if (list.length > prodLimit) bufAppend(tbody, `<tr><td colspan="8" class="p-4 text-center"><button onclick="prodLimit += 150; renderProducts(window.__lastProdList || null)" class="px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold">Mostrar más (${Math.min(prodLimit, list.length)} de ${list.length})</button></td></tr>`);
}

function filterProducts() {
  prodLimit = 150;
  const query = document.getElementById('search-input').value.toLowerCase();
  const filtered = products.filter(p => 
    (p.name && p.name.toLowerCase().includes(query)) || 
    (p.code && p.code.toLowerCase().includes(query))
  );
  renderProducts(filtered);
}

// CREAR NUEVO PRODUCTO
function openAddProductModal() {
  if (!currentUser || currentUser.role !== 'admin') return;
  
  const nextNumber = products.length + 1;
  const suggestedCode = `PROD-${String(nextNumber).padStart(3, '0')}`;
  
  document.getElementById('add-product-code').value = suggestedCode;
  document.getElementById('add-product-name').value = '';
  document.getElementById('add-product-stock').value = 0;
  document.getElementById('add-purchase-price').value = 0;
  document.getElementById('add-sale-price').value = 0;
  document.getElementById('add-sale-price-vat').value = '0.00';

  document.getElementById('add-product-modal').classList.remove('hidden');
}

function closeAddProductModal() {
  document.getElementById('add-product-modal').classList.add('hidden');
}

async function saveNewProduct() {
  if (!supabaseClient || currentUser.role !== 'admin') return;

  const code = document.getElementById('add-product-code').value.trim();
  const name = document.getElementById('add-product-name').value.trim();
  const stock = parseInt(document.getElementById('add-product-stock').value) || 0;
  const purchasePrice = parseFloat(document.getElementById('add-purchase-price').value) || 0;
  const salePrice = parseFloat(document.getElementById('add-sale-price').value) || 0;
  
  // Fórmula automática: Precio Venta * 1.19
  const salePriceVat = Number((salePrice * 1.19).toFixed(2));

  if (!name) {
    alert("⚠️ Debes asignar un nombre al nuevo producto.");
    return;
  }

  const newId = products.length > 0 ? Math.max(...products.map(p => p.id)) + 1 : 1;

  const { error } = await supabaseClient.from('products').insert([
    {
      id: newId,
      code: code || `PROD-${newId}`,
      name: name,
      category: 'General',
      stock: stock,
      min_stock: 5,
      purchase_price: purchasePrice,
      sale_price: salePrice,
      sale_price_vat: salePriceVat
    }
  ]);

  if (error) {
    alert("Error al guardar el nuevo producto: " + error.message);
    return;
  }

  if (stock > 0) {
    await supabaseClient.from('movements').insert([
      {
        type: 'IN',
        product_name: name,
        qty: stock,
        comment: 'Alta inicial de nuevo producto',
        user_role: currentUser.username.toUpperCase()
      }
    ]);
  }

  closeAddProductModal();
  await fetchProducts();
}

// EDICIÓN DE PRODUCTO EXISTENTE
function openEditProductModal(productId) {
  if (!currentUser || currentUser.role !== 'admin') return;

  const product = products.find(p => p.id === productId);
  if (!product) return;

  const salePrice = Number(product.sale_price || 0);
  const salePriceVat = salePrice * 1.19;

  document.getElementById('edit-product-id').value = product.id;
  document.getElementById('edit-product-name').value = product.name;
  document.getElementById('edit-product-stock').value = product.stock;
  document.getElementById('edit-purchase-price').value = product.purchase_price;
  document.getElementById('edit-sale-price').value = salePrice;
  document.getElementById('edit-sale-price-vat').value = salePriceVat.toFixed(2);

  document.getElementById('edit-product-modal').classList.remove('hidden');
}

function closeEditProductModal() {
  document.getElementById('edit-product-modal').classList.add('hidden');
}

async function saveProductEdit() {
  if (!supabaseClient || currentUser.role !== 'admin') return;

  const productId = parseInt(document.getElementById('edit-product-id').value);
  const newName = document.getElementById('edit-product-name').value.trim();
  const newStock = parseInt(document.getElementById('edit-product-stock').value);
  const newPurchasePrice = parseFloat(document.getElementById('edit-purchase-price').value) || 0;
  const newSalePrice = parseFloat(document.getElementById('edit-sale-price').value) || 0;
  
  // Fórmula automática: Precio Venta * 1.19
  const newSalePriceVat = Number((newSalePrice * 1.19).toFixed(2));

  if (!newName) {
    alert("⚠️ El nombre del producto no puede estar vacío.");
    return;
  }

  const { error } = await supabaseClient
    .from('products')
    .update({
      name: newName,
      stock: newStock,
      purchase_price: newPurchasePrice,
      sale_price: newSalePrice,
      sale_price_vat: newSalePriceVat
    })
    .eq('id', productId);

  if (error) {
    alert("Error al actualizar producto: " + error.message);
    return;
  }

  closeEditProductModal();
  await fetchProducts();
}

// BUSCADOR EN EL MODAL DE MOVIMIENTOS
function populateProductSelect() {
  const searchInput = document.getElementById('mov-product-search');
  const hiddenId = document.getElementById('mov-product-id');
  const resultsDiv = document.getElementById('mov-product-results');

  if (searchInput) searchInput.value = '';
  if (hiddenId) hiddenId.value = '';
  if (resultsDiv) {
    resultsDiv.classList.add('hidden');
    resultsDiv.innerHTML = '';
  }
}

function filterModalProducts() {
  const searchInput = document.getElementById('mov-product-search');
  const hiddenId = document.getElementById('mov-product-id');
  const resultsDiv = document.getElementById('mov-product-results');
  const query = searchInput.value.toLowerCase().trim();

  hiddenId.value = '';

  if (!query) {
    resultsDiv.classList.add('hidden');
    resultsDiv.innerHTML = '';
    return;
  }

  const filtered = products.filter(p => 
    (p.name && p.name.toLowerCase().includes(query)) || 
    (p.code && p.code.toLowerCase().includes(query))
  );

  if (filtered.length === 0) {
    resultsDiv.innerHTML = `<div class="p-3 text-xs text-slate-500 text-center">No se encontraron productos</div>`;
  } else {
    resultsDiv.innerHTML = filtered.map(p => `
      <div 
        onclick="selectModalProduct(${p.id}, '${p.name.replace(/'/g, "\\'")}', ${p.stock})"
        class="p-3 text-sm text-slate-200 hover:bg-indigo-600 hover:text-white cursor-pointer transition flex justify-between items-center"
      >
        <span><strong>${p.code || ''}</strong> - ${p.name}</span>
        <span class="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">Stock: ${p.stock}</span>
      </div>
    `).join('');
  }

  resultsDiv.classList.remove('hidden');
}

function selectModalProduct(id, name, stock) {
  document.getElementById('mov-product-search').value = `${name} (Stock: ${stock})`;
  document.getElementById('mov-product-id').value = id;
  document.getElementById('mov-product-results').classList.add('hidden');
}

function openMovementModal() {
  if (currentUser.role === 'viewer') return;
  populateProductSelect();
  document.getElementById('movement-modal').classList.remove('hidden');
}

function openMovementModalWithProduct(productId) {
  if (currentUser.role === 'viewer') return;
  openMovementModal();
  const product = products.find(p => p.id === productId);
  if (product) {
    selectModalProduct(product.id, product.name, product.stock);
  }
}

function closeMovementModal() {
  document.getElementById('movement-modal').classList.add('hidden');
  const resultsDiv = document.getElementById('mov-product-results');
  if (resultsDiv) resultsDiv.classList.add('hidden');
}

async function saveMovement() {
  if (!supabaseClient || currentUser.role === 'viewer') return;
  const type = document.getElementById('mov-type').value;
  const productId = parseInt(document.getElementById('mov-product-id').value);
  const qty = parseInt(document.getElementById('mov-qty').value);
  const comment = document.getElementById('mov-comment').value.trim();

  if (!productId) {
    alert("⚠️ Debes buscar y seleccionar un producto de la lista.");
    return;
  }

  if (!comment) {
    alert("⚠️ Debes introducir un comentario u observación obligatoria.");
    return;
  }

  const product = products.find(p => p.id === productId);
  if (!product) return;

  if (type === 'OUT' && product.stock < qty) {
    alert(`⚠️ Stock insuficiente. Solo hay ${product.stock} unidades disponibles.`);
    return;
  }

  const newStock = type === 'IN' ? product.stock + qty : product.stock - qty;

  const { error: updateError } = await supabaseClient
    .from('products')
    .update({ stock: newStock })
    .eq('id', productId);

  if (updateError) {
    alert("Error al actualizar stock: " + updateError.message);
    return;
  }

  await supabaseClient.from('movements').insert([
    {
      type: type,
      product_name: product.name,
      qty: qty,
      comment: comment,
      user_role: currentUser.username.toUpperCase()
    }
  ]);

  closeMovementModal();
  document.getElementById('mov-comment').value = '';
}

// PEDIDOS DE LA TIENDA WEB
let orders = [];
const ORDER_LABEL = {
  pendiente_pago: ["Esperando pago", "bg-slate-800 text-slate-300"],
  pagado: ["Pagado ✔", "bg-emerald-500/15 text-emerald-300"],
  por_whatsapp: ["Por WhatsApp", "bg-amber-500/15 text-amber-300"],
  entregado: ["Entregado", "bg-indigo-500/15 text-indigo-300"],
  rechazado: ["Pago rechazado", "bg-rose-500/15 text-rose-300"],
  cancelado: ["Cancelado", "bg-slate-800 text-slate-500"]
};
const escOrd = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const copOrd = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("es-CO");

async function fetchOrders() {
  if (!supabaseClient || !currentUser) return;
  const { data, error } = await supabaseClient.rpc("app_list_orders", { p_token: currentUser.token });
  if (error) { if (/sesi[oó]n expir/i.test(error.message || "")) handleRpcError(error, ""); return; }
  if (!data || unchanged("orders", data)) return;
  orders = data;
  renderOrders();
}

function renderOrders() {
  const body = document.getElementById("orders-table-body");
  if (!body) return;
  const filter = (document.getElementById("orders-filter") || {}).value || "atender";
  const attention = orders.filter(o => o.status === "pagado" || o.status === "por_whatsapp").length;
  const badge = document.getElementById("orders-badge");
  if (badge) { badge.innerText = attention; badge.classList.toggle("hidden", attention === 0); }
  const list = orders.filter(o => filter === "todos" ? true : (o.status === "pagado" || o.status === "por_whatsapp"));
  if (!list.length) {
    body.innerHTML = `<tr><td colspan="6" class="p-8 text-center text-slate-500">${filter === "todos" ? "Aún no hay pedidos." : "No hay pedidos por atender. 🎉"}</td></tr>`;
    return;
  }
  body.innerHTML = list.map(o => {
    const [label, cls] = ORDER_LABEL[o.status] || [o.status, "bg-slate-800 text-slate-300"];
    const items = (o.items || []).map(i => `${escOrd(i.qty)} × ${escOrd(i.name)}`).join("<br>");
    const where = o.delivery_type === "recoger" ? "Recoge en bodega" : [o.address, o.city, o.department].filter(Boolean).map(escOrd).join(", ");
    const ph = String(o.customer_phone || "").replace(/\D/g, "");
    const fecha = new Date(o.created_at).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
    const opts = Object.keys(ORDER_LABEL).map(s => `<option value="${s}" ${s === o.status ? "selected" : ""}>${ORDER_LABEL[s][0]}</option>`).join("");
    return `<tr class="align-top">
      <td class="p-4 whitespace-nowrap text-xs">${escOrd(fecha)}<div class="font-mono text-slate-400 mt-1">${escOrd(o.reference)}</div></td>
      <td class="p-4"><div class="font-semibold text-white">${escOrd(o.customer_name)}</div>
        <a class="text-indigo-400 text-xs" target="_blank" rel="noopener" href="https://wa.me/57${ph}">📱 ${escOrd(o.customer_phone)}</a>
        <div class="text-xs text-slate-400 mt-1">${where}</div>${o.notes ? `<div class="text-xs text-slate-500 mt-1">“${escOrd(o.notes)}”</div>` : ""}
        ${o.customer_doc ? `<div class="text-xs text-slate-500 mt-1">Factura: ${escOrd(o.customer_doc_type)} ${escOrd(o.customer_doc)}</div>` : ""}</td>
      <td class="p-4 text-xs leading-relaxed">${items}</td>
      <td class="p-4 whitespace-nowrap font-semibold text-white">${copOrd(o.total)}<div class="text-xs text-slate-500 font-normal">envío ${o.shipping > 0 ? copOrd(o.shipping) : "gratis"}</div></td>
      <td class="p-4"><span class="text-xs font-semibold px-2 py-1 rounded-lg ${cls}">${label}</span><div class="text-xs text-slate-500 mt-1">${o.payment_method === "wompi" ? "Wompi" : "WhatsApp"}</div></td>
      <td class="p-4"><select onchange="changeOrderStatus(${Number(o.id)}, this.value)" class="bg-slate-900 border border-slate-800 text-white text-xs rounded-lg px-2 py-2">${opts}</select></td>
    </tr>`;
  }).join("");
}

async function changeOrderStatus(id, status) {
  const { error } = await supabaseClient.rpc("app_set_order_status", { p_token: currentUser.token, p_id: id, p_status: status });
  if (error) { handleRpcError(error, "⚠️ "); }
  delete lastSig.orders;
  await fetchOrders();
}
