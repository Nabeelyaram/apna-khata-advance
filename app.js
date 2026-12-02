// ==============================================================================
// Apna Khata Advance - Luxury Financial Management Logic
// ==============================================================================

(function () {
  "use strict";

  const config = window.APP_CONFIG || {};
  const SESSION_KEY = "apna_khata_session_token";
  const USER_KEY = "apna_khata_user_info";
  const THEME_KEY = "apna_khata_theme_choice";

  let deferredInstallPrompt = null;

  // Selected Month for filtering (Default: Current Month YYYY-MM)
  const now = new Date();
  let selectedYear = now.getFullYear();
  let selectedMonth = now.getMonth(); // 0-indexed
  let isAllTime = false;

  const state = {
    user: null,
    token: localStorage.getItem(SESSION_KEY) || "",
    currentTab: "dashboard",
    familyMembers: [],
    khataEntries: [],
    committees: [],
    finances: [],
    rollovers: [],
    privateKhataSelectedPerson: "",
    sharedKhataSelectedPerson: ""
  };

  const $ = (id) => document.getElementById(id);

  const money = (val) => "Rs " + Number(val || 0).toLocaleString("en-PK");
  const formatDate = (isoStr) => {
    if (!isoStr) return "";
    return new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(isoStr));
  };
  const formatDateTime = (isoStr) => {
    if (!isoStr) return "";
    return new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date(isoStr));
  };

  function toast(message) {
    const el = $("toastNotice");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  // ----------------------------------------------------------------------------
  // THEME TOGGLE (DARK vs LIGHT)
  // ----------------------------------------------------------------------------
  function initTheme() {
    const savedTheme = localStorage.getItem(THEME_KEY) || "dark";
    applyTheme(savedTheme);
  }

  function applyTheme(theme) {
    if (theme === "light") {
      document.body.classList.add("light-theme");
      $("themeIcon").textContent = "🌙";
      $("themeLabel").textContent = "Dark";
    } else {
      document.body.classList.remove("light-theme");
      $("themeIcon").textContent = "☀️";
      $("themeLabel").textContent = "Light";
    }
    localStorage.setItem(THEME_KEY, theme);
  }

  function toggleTheme() {
    const isLight = document.body.classList.contains("light-theme");
    applyTheme(isLight ? "dark" : "light");
  }

  // ----------------------------------------------------------------------------
  // PWA INSTALL PROMPT
  // ----------------------------------------------------------------------------
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    const banner = $("installBanner");
    if (banner && !window.matchMedia("(display-mode: standalone)").matches) {
      banner.style.display = "flex";
    }
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    const banner = $("installBanner");
    if (banner) banner.style.display = "none";
    toast("App install ho gayi hai!");
  });

  if (window.matchMedia("(display-mode: standalone)").matches) {
    const banner = $("installBanner");
    if (banner) banner.style.display = "none";
  }

  // ----------------------------------------------------------------------------
  // MONTH NAVIGATION LOGIC
  // ----------------------------------------------------------------------------
  function updateMonthDisplay() {
    if (isAllTime) {
      $("currentMonthDisplay").textContent = "All Time (Mukammal)";
      return;
    }
    const d = new Date(selectedYear, selectedMonth, 1);
    $("currentMonthDisplay").textContent = new Intl.DateTimeFormat("en-PK", {
      month: "long",
      year: "numeric"
    }).format(d);
  }

  function getMonthPrefix() {
    if (isAllTime) return "";
    const m = String(selectedMonth + 1).padStart(2, "0");
    return `${selectedYear}-${m}`;
  }

  function changeMonth(delta) {
    isAllTime = false;
    selectedMonth += delta;
    if (selectedMonth > 11) {
      selectedMonth = 0;
      selectedYear++;
    } else if (selectedMonth < 0) {
      selectedMonth = 11;
      selectedYear--;
    }
    updateMonthDisplay();
    renderAllViews();
  }

  // ----------------------------------------------------------------------------
  // REST API
  // ----------------------------------------------------------------------------
  async function api(path, options = {}) {
    const headers = {
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${config.supabaseAnonKey}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    };
    if (state.token) {
      headers["X-App-Session"] = state.token;
    }

    const response = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
      ...options,
      headers
    });

    const text = await response.text();
    if (!response.ok) {
      let errMsg = `Request failed (${response.status})`;
      try {
        const json = JSON.parse(text);
        errMsg = json.message || json.error || errMsg;
      } catch (_) {}
      throw new Error(errMsg);
    }
    return text ? JSON.parse(text) : null;
  }

  // ----------------------------------------------------------------------------
  // AUTH & SESSIONS
  // ----------------------------------------------------------------------------
  function checkExistingSession() {
    if (!state.token) {
      showAuth();
      return;
    }
    api("rpc/app_restore_session", {
      method: "POST",
      body: JSON.stringify({ input_token: state.token })
    })
      .then((res) => {
        if (res && res.authenticated && res.user) {
          state.user = res.user;
          localStorage.setItem(USER_KEY, JSON.stringify(res.user));
          showApp();
          loadAllData();
        } else {
          logout();
        }
      })
      .catch((err) => {
        console.warn("Session restore error:", err);
        logout();
      });
  }

  let failedLoginAttempts = 0;
  let lockoutUntilTimestamp = 0;

  async function handleLogin(e) {
    e.preventDefault();

    if (Date.now() < lockoutUntilTimestamp) {
      const waitSec = Math.ceil((lockoutUntilTimestamp - Date.now()) / 1000);
      alert(`Security Notice: 5 ghalat attempts ki wajah se login temporary lock hai. Meherbani farma kar ${waitSec} seconds intezar karein.`);
      return;
    }

    const phone = $("loginPhone").value.trim();
    const password = $("loginPassword").value;
    const btn = $("loginSubmitBtn");

    try {
      btn.disabled = true;
      btn.textContent = "Checking...";
      const res = await api("rpc/app_login", {
        method: "POST",
        body: JSON.stringify({ input_phone: phone, input_password: password })
      });

      if (!res || !res.success) {
        failedLoginAttempts++;
        if (failedLoginAttempts >= 5) {
          lockoutUntilTimestamp = Date.now() + 60000;
          failedLoginAttempts = 0;
          throw new Error("Security Alert: 5 bar ghalat password darj kiya gaya. Account security ke liye 60 seconds ka cooldown laga diya gaya hai.");
        }
        throw new Error(res?.error || "Login fail ho gaya");
      }

      failedLoginAttempts = 0;
      lockoutUntilTimestamp = 0;
      state.token = res.session_token;
      state.user = res.user;
      localStorage.setItem(SESSION_KEY, state.token);
      localStorage.setItem(USER_KEY, JSON.stringify(state.user));

      toast(`Khushamdeed ${state.user.name}!`);
      showApp();
      loadAllData();
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Khata Kholein";
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    const name = $("regName").value.trim();
    const role = $("regRole").value;
    const phone = $("regPhone").value.trim();
    const password = $("regPassword").value;
    const isNewFamMode = $("regModeNewFam") ? $("regModeNewFam").classList.contains("active") : true;
    const familyName = isNewFamMode ? $("regFamilyName").value.trim() : null;
    const joinCode = !isNewFamMode ? $("regJoinCode").value.trim() : null;
    const btn = $("regSubmitBtn");

    if (!isNewFamMode && (!joinCode || joinCode.length < 4)) {
      alert("Meherbani farma kar 6-digit Family Invite Code darj karein jo ghar ke Sarbarah se mila hai.");
      return;
    }

    try {
      btn.disabled = true;
      btn.textContent = "Profile ban rahi hai...";
      const res = await api("rpc/app_register", {
        method: "POST",
        body: JSON.stringify({
          input_phone: phone,
          input_name: name,
          input_password: password,
          input_family_name: familyName || null,
          input_join_code: joinCode || null,
          input_role: role
        })
      });

      if (!res || !res.success) {
        throw new Error(res?.error || "Registration fail ho gayi");
      }

      state.token = res.session_token;
      state.user = res.user;
      localStorage.setItem(SESSION_KEY, state.token);
      localStorage.setItem(USER_KEY, JSON.stringify(state.user));

      toast(`Profile ban gayi! Khushamdeed ${state.user.name}`);
      showApp();
      loadAllData();
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Profile Banayein & Shuru Karein";
    }
  }

  async function handleDeleteProfile() {
    if (!confirm("Khabardaar! Kya aap waqai apni profile mukammal tor par DELETE karna chahte hain? Yeh amal wapas nahi ho sakta.")) return;
    try {
      const res = await api("rpc/app_delete_profile", { method: "POST", body: "{}" });
      if (res && res.success) {
        alert("Aap ki profile delete ho gayi hai.");
        logout();
      } else {
        alert(res?.error || "Delete fail");
      }
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleSwitchFamily(e) {
    e.preventDefault();
    const code = $("switchFamilyCode").value.trim();
    try {
      const res = await api("rpc/app_join_family", {
        method: "POST",
        body: JSON.stringify({ input_code: code })
      });
      if (res && res.success) {
        toast("Family change ho gayi: " + res.family_name);
        closeModal("switchFamilyModal");
        state.user.family_name = res.family_name;
        state.user.invite_code = res.invite_code;
        showApp();
        loadAllData();
      } else {
        alert(res?.error || "Join fail");
      }
    } catch (err) {
      alert(err.message);
    }
  }

  // ----------------------------------------------------------------------------
  // SECURE FORGOT PASSWORD / RESET PIN
  // ----------------------------------------------------------------------------
  async function handleResetPassword(e) {
    e.preventDefault();
    const phone = $("resetPhone").value.trim();
    const name = $("resetName").value.trim();
    const code = $("resetJoinCode").value.trim();
    const newPass = $("resetNewPassword").value;
    const confirmPass = $("resetConfirmPassword").value;
    const btn = $("btnSubmitResetPwd");

    if (!phone) {
      alert("Baraye meherbani apna registered Mobile Number likhein.");
      return;
    }

    if (!name && !code) {
      alert("Security tasdeeq ke liye apna Registered Naam ya Family Invite Code zaroor darj karein.");
      return;
    }

    if (newPass !== confirmPass) {
      alert("Naya password aur Confirm password aapas mein match nahi kar rahe!");
      return;
    }

    if (newPass.length < 4) {
      alert("Naya password kam az kam 4 characters ya digits ka hona chahiye.");
      return;
    }

    try {
      btn.disabled = true;
      btn.textContent = "Verifying & Updating...";

      const res = await api("rpc/app_reset_password", {
        method: "POST",
        body: JSON.stringify({
          input_phone: phone,
          input_name: name || null,
          input_join_code: code || null,
          input_new_password: newPass
        })
      });

      if (!res || !res.success) {
        throw new Error(res?.error || "Password reset fail ho gaya.");
      }

      alert("Mubarak ho! " + res.message);

      // Clear reset inputs
      $("resetNewPassword").value = "";
      $("resetConfirmPassword").value = "";

      // Switch back to login form & pre-fill phone and password
      if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "none";
      $("loginForm").style.display = "block";
      $("tabLoginBtn").classList.add("active");
      $("loginPhone").value = phone;
      $("loginPassword").value = newPass;
      $("loginPassword").focus();

      toast("Ab 'Khata Kholein' par click kar ke login karein!");
    } catch (err) {
      alert(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Naya Password Set Karein";
    }
  }

  // ----------------------------------------------------------------------------
  // PROFILE PICTURE & AVATAR
  // ----------------------------------------------------------------------------
  function handleAvatarFileSelected(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Baraye meherbani image file select karein.");
      return;
    }

    const reader = new FileReader();
    reader.onload = function(evt) {
      const img = new Image();
      img.onload = function() {
        // Resize to 128x128 for crisp display & tiny storage size (under 10KB)
        const canvas = document.createElement("canvas");
        const size = 128;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");

        // Crop centered square
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;

        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);

        saveUserAvatar(dataUrl);
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function saveUserAvatar(dataUrl) {
    if (!state.user) return;
    state.user.avatar_url = dataUrl;
    localStorage.setItem("user_avatar_" + state.user.id, dataUrl);
    localStorage.setItem(USER_KEY, JSON.stringify(state.user));

    updateUserAvatarUI();
    renderFamilyMembers();
    toast("Profile tasveer lag gayi!");

    // Also attempt saving to database (if avatar_url column exists)
    try {
      await api(`app_users?id=eq.${state.user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ avatar_url: dataUrl })
      });
    } catch (_) {
      // Column may not exist in DB yet, local storage ensures it works immediately
    }
  }

  async function removeUserAvatar() {
    if (!state.user) return;
    state.user.avatar_url = null;
    localStorage.removeItem("user_avatar_" + state.user.id);
    localStorage.setItem(USER_KEY, JSON.stringify(state.user));

    updateUserAvatarUI();
    renderFamilyMembers();
    toast("Profile tasveer hata di gayi");

    try {
      await api(`app_users?id=eq.${state.user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ avatar_url: null })
      });
    } catch (_) {}
  }

  // ----------------------------------------------------------------------------
  // CHANGE PASSWORD
  // ----------------------------------------------------------------------------
  async function handleChangePassword(e) {
    e.preventDefault();
    const oldPass = $("oldPasswordInput").value;
    const newPass = $("newPasswordInput").value;
    const confirmPass = $("confirmNewPasswordInput").value;

    if (!oldPass) {
      alert("Baraye meherbani mojooda purana password likhein.");
      return;
    }
    if (newPass !== confirmPass) {
      alert("Naya password aur Confirm password match nahi kar rahe!");
      return;
    }
    if (newPass.length < 4) {
      alert("Naya password kam az kam 4 huroof ya digits ka hona chahiye.");
      return;
    }

    const btn = $("btnSubmitChangePassword");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Checking...";
    }

    try {
      const res = await api("rpc/app_change_password", {
        method: "POST",
        body: JSON.stringify({
          input_old_password: oldPass,
          input_new_password: newPass,
          input_user_id: state.user?.id,
          input_token: state.token
        })
      });

      if (res && res.success) {
        toast("Password kamyabi se tabdeel ho gaya!");
        $("changePasswordForm").reset();
      } else {
        alert(res?.error || "Password tabdeel nahi ho saka.");
      }
    } catch (err) {
      if (err.message && (err.message.includes("404") || err.message.includes("not find"))) {
        alert("Password change karne ke liye Supabase SQL Editor mein latest supabase_setup.sql run karein.");
      } else {
        alert("Password change fail: " + err.message);
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Password Update Karein";
      }
    }
  }

  async function logout() {
    try {
      if (state.token) {
        await api("rpc/app_logout", { method: "POST", body: "{}" });
      }
    } catch (_) {}
    state.token = "";
    state.user = null;
    state.familyMembers = [];
    state.khataEntries = [];
    state.committees = [];
    state.finances = [];
    state.rollovers = [];
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(USER_KEY);
    sessionStorage.clear();

    // Clear form inputs
    if ($("loginPhone")) $("loginPhone").value = "";
    if ($("loginPassword")) $("loginPassword").value = "";
    if ($("regName")) $("regName").value = "";
    if ($("regPhone")) $("regPhone").value = "";
    if ($("regPassword")) $("regPassword").value = "";
    if ($("regFamilyName")) $("regFamilyName").value = "";
    if ($("regJoinCode")) $("regJoinCode").value = "";

    showAuth();
  }

  function showAuth() {
    $("authScreen").style.display = "flex";
    $("mainApp").style.display = "none";
    $("loginForm").style.display = "block";
    $("registerForm").style.display = "none";
    if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "none";
    $("tabLoginBtn").classList.add("active");
    $("tabRegisterBtn").classList.remove("active");
  }

  function updateUserAvatarUI() {
    if (!state.user) return;
    const localAvatar = localStorage.getItem("user_avatar_" + state.user.id);
    const avatar = state.user.avatar_url || localAvatar;
    if (avatar) {
      state.user.avatar_url = avatar;
    }

    const headerAvatar = $("userAvatarChar");
    if (headerAvatar) {
      if (avatar) {
        headerAvatar.innerHTML = `<img src="${avatar}" alt="Avatar">`;
      } else {
        headerAvatar.textContent = state.user.name.charAt(0).toUpperCase();
      }
    }

    const settingsAvatar = $("settingsAvatarPreview");
    if (settingsAvatar) {
      if (avatar) {
        settingsAvatar.innerHTML = `<img src="${avatar}" alt="Avatar">`;
      } else {
        settingsAvatar.textContent = state.user.name.charAt(0).toUpperCase();
      }
    }
  }

  function showApp() {
    $("authScreen").style.display = "none";
    $("mainApp").style.display = "flex";

    if (state.user) {
      updateUserAvatarUI();
      $("headerFamilyName").textContent = "👨‍👩‍👧‍👦 " + (state.user.family_name || "Family");
      $("headerInviteCode").textContent = state.user.invite_code || "------";

      // Settings screen details
      $("settingsUserName").textContent = state.user.name;
      $("settingsUserPhone").textContent = state.user.phone;
      $("settingsUserRole").textContent = state.user.role || "Member";
      $("settingsFamilyName").textContent = state.user.family_name || "Family";
    }
    updateMonthDisplay();
  }

  // ----------------------------------------------------------------------------
  // DATA LOAD & RENDERING
  // ----------------------------------------------------------------------------
  async function loadAllData() {
    try {
      await Promise.allSettled([
        loadFamilyMembers(),
        loadKhata(),
        loadCommittees(),
        loadFinances(),
        loadRollovers()
      ]);
      renderAllViews();
      renderFamilyMembers();
      checkRolloverPrompt();
    } catch (err) {
      console.error("loadAllData critical:", err);
      renderAllViews();
    }
  }

  async function loadFamilyMembers() {
    try {
      const famId = state.user?.family_id;
      if (!famId) {
        state.familyMembers = [];
        renderFamilyMembers();
        return;
      }

      // 1. Direct query from app_users table (fast, reliable, active members)
      const users = await api(`app_users?family_id=eq.${famId}&is_active=eq.true&order=created_at.asc`);
      if (Array.isArray(users) && users.length) {
        state.familyMembers = users.map((u) => ({
          id: u.id,
          name: u.name,
          phone: u.phone,
          role: u.relation_role || "Member",
          joined_at: u.created_at,
          avatar_url: u.avatar_url || null
        }));
      } else {
        // Fallback to RPC if direct table query was empty
        try {
          const res = await api("rpc/get_family_members", {
            method: "POST",
            body: JSON.stringify({ input_family_id: famId, input_token: state.token })
          });
          state.familyMembers = Array.isArray(res) ? res : [];
        } catch (_) {
          state.familyMembers = [];
        }
      }
    } catch (e) {
      console.warn("loadFamilyMembers err:", e);
      state.familyMembers = [];
    }
    renderFamilyMembers();
  }

  async function loadKhata() {
    try {
      const myId = state.user?.id;
      const famId = state.user?.family_id;
      if (!myId) {
        state.khataEntries = [];
        return;
      }

      // 1. Fetch personal private entries ONLY for this logged-in user
      const privPromise = api(`khata_entries?user_id=eq.${myId}&is_private=eq.true&order=entry_date.desc`);

      // 2. Fetch shared family entries for this family
      const sharedPromise = famId
        ? api(`khata_entries?family_id=eq.${famId}&is_private=eq.false&order=entry_date.desc`)
        : Promise.resolve([]);

      const [privRes, sharedRes] = await Promise.all([privPromise, sharedPromise]);
      const privList = Array.isArray(privRes) ? privRes : [];
      const sharedList = Array.isArray(sharedRes) ? sharedRes : [];

      state.khataEntries = [...privList, ...sharedList].sort(
        (a, b) => new Date(b.entry_date) - new Date(a.entry_date)
      );
    } catch (e) {
      console.warn("loadKhata err:", e);
      state.khataEntries = [];
    }
  }

  async function loadCommittees() {
    try {
      const famId = state.user?.family_id;
      const path = famId ? `committees?family_id=eq.${famId}&order=created_at.desc` : "committees?select=*&order=created_at.desc";
      state.committees = (await api(path)) || [];
    } catch (e) {
      console.warn("loadCommittees err:", e);
      state.committees = [];
    }
  }

  async function loadFinances() {
    try {
      const famId = state.user?.family_id;
      const path = famId ? `household_finance?family_id=eq.${famId}&order=entry_date.desc` : "household_finance?select=*&order=entry_date.desc";
      state.finances = (await api(path)) || [];
    } catch (e) {
      console.warn("loadFinances err:", e);
      state.finances = [];
    }
  }

  async function loadRollovers() {
    try {
      const famId = state.user?.family_id;
      const path = famId ? `month_rollovers?family_id=eq.${famId}&order=created_at.desc` : "month_rollovers?select=*";
      state.rollovers = (await api(path)) || [];
    } catch (e) {
      console.warn("loadRollovers err:", e);
      state.rollovers = [];
    }
  }

  function renderAllViews() {
    renderDashboard();
    renderKhata();
    renderCommittees();
    renderFinances();
  }

  // ----------------------------------------------------------------------------
  // MONTH FILTERING HELPER
  // ----------------------------------------------------------------------------
  function filterByMonth(rows, dateField = "entry_date") {
    const prefix = getMonthPrefix();
    if (!prefix) return rows;
    return rows.filter((r) => r[dateField] && r[dateField].startsWith(prefix));
  }

  // ----------------------------------------------------------------------------
  // MONTHLY ROLLOVER PROMPT CHECK
  // ----------------------------------------------------------------------------
  function checkRolloverPrompt() {
    const curPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    
    // Check if current month already has a rollover
    const hasCurrentRollover = state.rollovers.some((r) => r.month_str === curPrefix);
    if (hasCurrentRollover) {
      $("rolloverBanner").style.display = "none";
      return;
    }

    // Calculate previous month savings
    let pYear = now.getFullYear();
    let pMonth = now.getMonth() - 1;
    if (pMonth < 0) { pMonth = 11; pYear--; }
    const prevPrefix = `${pYear}-${String(pMonth + 1).padStart(2, "0")}`;

    let pInc = 0, pExp = 0;
    state.finances.forEach((r) => {
      if (r.entry_date && r.entry_date.startsWith(prevPrefix)) {
        if (r.finance_type === "income") pInc += Number(r.amount || 0);
        else pExp += Number(r.amount || 0);
      }
    });

    const prevSavings = pInc - pExp;
    if (prevSavings > 0) {
      $("rolloverPrevSavings").textContent = money(prevSavings);
      $("rolloverBanner").style.display = "flex";
      $("btnAcceptRollover").onclick = () => acceptRollover(curPrefix, prevSavings);
    } else {
      $("rolloverBanner").style.display = "none";
    }
  }

  async function acceptRollover(monthStr, amount) {
    try {
      // 1. Insert rollover record
      await api("month_rollovers", {
        method: "POST",
        body: JSON.stringify({
          user_id: state.user.id,
          family_id: state.user.family_id,
          month_str: monthStr,
          carried_forward_savings: amount,
          note: "Pichle maheenay ki bachat forward ki gayi"
        })
      });

      // 2. Add as income entry in household finance for this month
      await api("household_finance", {
        method: "POST",
        body: JSON.stringify({
          user_id: state.user.id,
          family_id: state.user.family_id,
          finance_type: "income",
          category: "Pichle Maah Ki Bachat (Rollover)",
          amount: amount,
          note: "Carried forward from previous month"
        })
      });

      $("rolloverBanner").style.display = "none";
      toast("Pichli bachat naye maah me shamil kar di gayi!");
      await loadFinances();
      await loadRollovers();
      renderAllViews();
    } catch (err) {
      alert("Rollover fail: " + err.message);
    }
  }

  // ----------------------------------------------------------------------------
  // DASHBOARD & ANIMATED CHART
  // ----------------------------------------------------------------------------
  function renderDashboard() {
    const curFinances = filterByMonth(state.finances).filter((f) => !state.user?.family_id || f.family_id === state.user.family_id);
    let inc = 0, exp = 0;

    curFinances.forEach((r) => {
      const amt = Number(r.amount || 0);
      if (r.finance_type === "income") inc += amt;
      else exp += amt;
    });

    const savings = inc - exp;
    $("dashMonthIncome").textContent = money(inc);
    $("dashMonthExpense").textContent = money(exp);
    $("dashMonthSavings").textContent = (savings >= 0 ? "+" : "") + money(savings);

    // Chart Values
    $("chartIncomeVal").textContent = money(inc);
    $("chartExpenseVal").textContent = money(exp);
    $("chartSavingsVal").textContent = money(Math.max(0, savings));

    // Animated Bar Calculations
    const maxVal = Math.max(inc, exp, 1);
    const incWidth = Math.min(100, Math.round((inc / maxVal) * 100));
    const expWidth = Math.min(100, Math.round((exp / maxVal) * 100));
    const savWidth = Math.min(100, Math.round((Math.max(0, savings) / maxVal) * 100));

    // Smooth Bar width animation
    setTimeout(() => {
      $("barIncome").style.width = incWidth + "%";
      $("barExpense").style.width = expWidth + "%";
      $("barSavings").style.width = savWidth + "%";
    }, 50);

    // Private Khata Totals (Strictly for CURRENT LOGGED-IN USER)
    const myId = state.user?.id;
    const myFamId = state.user?.family_id;

    let privRec = 0;
    if (myId) {
      filterByMonth(state.khataEntries)
        .filter((r) => r.is_private && r.user_id === myId)
        .forEach((r) => {
          if (r.entry_type === "receivable") privRec += Number(r.amount || 0);
          else if (r.entry_type === "settlement_received") privRec -= Number(r.amount || 0);
        });
    }
    $("dashReceivable").textContent = money(Math.max(0, privRec));

    // Recent Activity (Strict privacy: only current user's private OR family's shared)
    const recent = $("recentActivityList");
    if (!recent) return;

    const filteredK = filterByMonth(state.khataEntries).filter((k) =>
      (k.is_private && Boolean(myId) && k.user_id === myId) ||
      (!k.is_private && Boolean(myFamId) && k.family_id === myFamId)
    );
    const combined = [
      ...filteredK.map((k) => ({
        type: k.is_private ? "🔒 Zaati Khata" : "👨‍👩‍👧 Family Khata",
        title: `${k.person_name} (${k.entry_type})`,
        amount: k.amount,
        date: k.entry_date,
        isPositive: k.entry_type === "receivable" || k.entry_type === "settlement_paid"
      })),
      ...curFinances.map((f) => ({
        type: f.finance_type === "income" ? "Aamdan" : "Kharch",
        title: f.category,
        amount: f.amount,
        date: f.entry_date,
        isPositive: f.finance_type === "income"
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 6);

    if (!combined.length) {
      recent.innerHTML = `<div class="empty-state"><p>Is period me koi activity nahi hai.</p></div>`;
      return;
    }

    recent.innerHTML = combined.map((item) => `
      <div class="item-card">
        <div style="display:flex; align-items:center; gap:12px;">
          <div>
            <h4 style="font-size:15px; font-weight:800;">${escapeHtml(item.title)}</h4>
            <span style="font-size:12px; color:var(--text-muted);">${item.type} · ${formatDateTime(item.date)}</span>
          </div>
        </div>
        <span class="item-amount ${item.isPositive ? "amount-receivable" : "amount-payable"}">
          ${item.isPositive ? "+" : "-"}${money(item.amount)}
        </span>
      </div>
    `).join("");
  }

  // ----------------------------------------------------------------------------
  // FAMILY TREE & MEMBER DIRECTORY
  // ----------------------------------------------------------------------------
  // ----------------------------------------------------------------------------
  // FAMILY TREE & MEMBER DIRECTORY
  // ----------------------------------------------------------------------------
  function renderFamilyMembers() {
    const list = $("familyMemberList");
    if (!list) return;

    if (!state.familyMembers.length) {
      list.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;"><p>Abhi koi doosra member shamil nahi hai. Apne ghar walon ko Family Code share karein.</p></div>`;
      return;
    }

    list.innerHTML = state.familyMembers.map((m) => {
      const isMe = state.user && m.id === state.user.id;
      const joinedStr = m.joined_at ? formatDate(m.joined_at) : "";
      const avatarSrc = m.avatar_url || (isMe ? (state.user?.avatar_url || localStorage.getItem("user_avatar_" + state.user?.id)) : null);
      const avatarHtml = avatarSrc
        ? `<img src="${avatarSrc}" alt="${escapeHtml(m.name)}" style="width:100%; height:100%; border-radius:50%; object-fit:cover;">`
        : escapeHtml(m.name.charAt(0).toUpperCase());

      return `
        <div class="stat-card" style="padding:18px; border-left: 4px solid var(--primary); display:flex; align-items:center; gap:14px;">
          <div class="user-avatar" style="width:52px; height:52px; font-size:22px; flex-shrink: 0; overflow:hidden;">
            ${avatarHtml}
          </div>
          <div style="flex: 1; min-width: 0;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
              <h4 style="font-size:16px; font-weight:800; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                ${escapeHtml(m.name)}
              </h4>
              ${isMe ? `<span style="font-size:10px; background:var(--primary-glow); color:var(--primary); padding:2px 8px; border-radius:10px; font-weight:800;">Aap</span>` : ""}
            </div>
            <div style="font-size:13px; color:var(--text-muted); margin-top:2px;">
              Rishta: <strong style="color:var(--text-main);">${escapeHtml(m.role || "Member")}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; font-size:12px; color:var(--text-muted); margin-top:4px; flex-wrap:wrap; gap:4px;">
              <span>📱 ${escapeHtml(m.phone)}</span>
              ${joinedStr ? `<span>📅 Shamil: ${joinedStr}</span>` : ""}
            </div>
          </div>
        </div>`;
    }).join("");
  }

  // ----------------------------------------------------------------------------
  // KHATA VIEWS (PEOPLE LEDGER & PERSON-WISE BALANCE)
  // ----------------------------------------------------------------------------
  function updateGrandTotalCards(prefix, entries) {
    let rec = 0;
    let pay = 0;
    entries.forEach((r) => {
      const amt = Number(r.amount || 0);
      if (r.entry_type === "receivable") rec += amt;
      else if (r.entry_type === "payable") pay += amt;
      else if (r.entry_type === "settlement_received") rec -= amt;
      else if (r.entry_type === "settlement_paid") pay -= amt;
    });

    const net = rec - pay;
    const elRec = $(prefix + "GrandRec");
    const elPay = $(prefix + "GrandPay");
    const elNetTitle = $(prefix + "GrandNetTitle");
    const elNet = $(prefix + "GrandNet");

    if (elRec) elRec.textContent = money(Math.max(0, rec));
    if (elPay) elPay.textContent = money(Math.max(0, pay));

    if (elNet && elNetTitle) {
      if (net > 0) {
        elNetTitle.textContent = "Kul lene hain";
        elNet.textContent = money(net);
      } else if (net < 0) {
        elNetTitle.textContent = "Kul dene hain";
        elNet.textContent = money(Math.abs(net));
      } else {
        elNetTitle.textContent = "Hisaab Barabar";
        elNet.textContent = money(0);
      }
    }
  }

  function renderKhata() {
    const privList = $("privateKhataList");
    const sharedList = $("sharedKhataList");

    const filtered = filterByMonth(state.khataEntries);
    const myId = state.user?.id;
    const myFamId = state.user?.family_id;
    const privEntries = filtered.filter((r) => r.is_private && Boolean(myId) && r.user_id === myId);
    const sharedEntries = filtered.filter((r) => !r.is_private && Boolean(myFamId) && r.family_id === myFamId);

    // Update 3 Grand Total Stat Cards (Image 1 Style)
    updateGrandTotalCards("priv", privEntries);
    updateGrandTotalCards("shared", sharedEntries);

    const privSelected = (state.privateKhataSelectedPerson || "").trim();
    const sharedSelected = (state.sharedKhataSelectedPerson || "").trim();

    // Render Person Summaries (Image 2 Style) with Click-to-Filter
    const privPersonMap = renderPersonSummary("privatePersonSummaryList", privEntries, privSelected, (pName) => {
      if (state.privateKhataSelectedPerson && state.privateKhataSelectedPerson.toLowerCase() === pName.toLowerCase()) {
        state.privateKhataSelectedPerson = "";
        toast("Person filter khatam — tamam zaati records nazar aa rahe hain");
      } else {
        state.privateKhataSelectedPerson = pName;
        toast(`Filtered by: ${pName}`);
      }
      renderKhata();
    });

    const sharedPersonMap = renderPersonSummary("sharedPersonSummaryList", sharedEntries, sharedSelected, (pName) => {
      if (state.sharedKhataSelectedPerson && state.sharedKhataSelectedPerson.toLowerCase() === pName.toLowerCase()) {
        state.sharedKhataSelectedPerson = "";
        toast("Person filter khatam — tamam family records nazar aa rahe hain");
      } else {
        state.sharedKhataSelectedPerson = pName;
        toast(`Filtered by: ${pName}`);
      }
      renderKhata();
    });

    const privVisibleEntries = privSelected
      ? privEntries.filter((r) => (r.person_name || "").trim().toLowerCase() === privSelected.toLowerCase())
      : privEntries;

    const sharedVisibleEntries = sharedSelected
      ? sharedEntries.filter((r) => (r.person_name || "").trim().toLowerCase() === sharedSelected.toLowerCase())
      : sharedEntries;

    renderKhataPersonBanner("privateKhataPersonBanner", privSelected, privPersonMap, privVisibleEntries.length, () => {
      state.privateKhataSelectedPerson = "";
      toast("Person filter khatam — tamam zaati records nazar aa rahe hain");
      renderKhata();
    });

    renderKhataPersonBanner("sharedKhataPersonBanner", sharedSelected, sharedPersonMap, sharedVisibleEntries.length, () => {
      state.sharedKhataSelectedPerson = "";
      toast("Person filter khatam — tamam family records nazar aa rahe hain");
      renderKhata();
    });

    if (privList) {
      if (!privVisibleEntries.length) {
        privList.innerHTML = `<div class="empty-state"><p>${privSelected ? `${escapeHtml(privSelected)} ka is period me koi Zaati Private record nahi hai.` : "Is period me koi Zaati Private entry nahi hai."}</p></div>`;
      } else {
        privList.innerHTML = privVisibleEntries.map((row) => renderKhataCard(row, true)).join("");
      }
    }

    if (sharedList) {
      if (!sharedVisibleEntries.length) {
        sharedList.innerHTML = `<div class="empty-state"><p>${sharedSelected ? `${escapeHtml(sharedSelected)} ka is period me koi Family Shared record nahi hai.` : "Is period me koi Family Shared entry nahi hai."}</p></div>`;
      } else {
        sharedList.innerHTML = sharedVisibleEntries.map((row) => renderKhataCard(row, false)).join("");
      }
    }

    document.querySelectorAll("[data-edit-khata]").forEach((btn) => {
      btn.addEventListener("click", () => openEditKhata(btn.dataset.editKhata));
    });
    document.querySelectorAll("[data-del-khata]").forEach((btn) => {
      btn.addEventListener("click", () => deleteKhata(btn.dataset.delKhata));
    });
  }

  function renderKhataPersonBanner(bannerId, selectedPerson, personMap, filteredCount, onClear) {
    const banner = $(bannerId);
    if (!banner) return;

    if (!selectedPerson) {
      banner.classList.add("hidden");
      banner.innerHTML = "";
      return;
    }

    const pData = personMap.get(selectedPerson.toLowerCase());
    const net = pData ? pData.receivable - pData.payable : 0;
    const isPayable = net < 0;
    const statusHtml = net === 0
      ? `Hisaab Barabar hai: <b>${money(0)}</b>`
      : `${isPayable ? "Is ko dene hain: " : "Is se lene hain: "}<b>${money(Math.abs(net))}</b>`;

    banner.innerHTML = `
      <div class="person-banner-content">
        <div class="banner-title">
          <span class="banner-avatar">👤</span>
          <div>
            <strong>${escapeHtml(selectedPerson)} ka Khata</strong>
            <span class="banner-status-tag ${isPayable ? "payable" : "receivable"}">${statusHtml}</span>
          </div>
        </div>
        <div class="banner-meta">
          <span>Kul ${filteredCount} entries filtered</span>
          <button type="button" class="banner-clear-btn" data-clear-person-filter>✕ Clear Filter</button>
        </div>
      </div>
    `;
    banner.classList.remove("hidden");
    banner.querySelector("[data-clear-person-filter]")?.addEventListener("click", onClear);
  }

  function renderPersonSummary(containerId, entries, selectedPerson = "", onSelectPerson = null) {
    const container = $(containerId);
    const map = new Map();
    if (!container) return map;

    if (!entries.length) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1; padding:24px;"><p>Is period me koi record mojood nahi.</p></div>`;
      return map;
    }

    // Group by person_name (case-insensitive)
    entries.forEach((r) => {
      const name = (r.person_name || "").trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, { name, receivable: 0, payable: 0, count: 0 });
      const person = map.get(key);
      const amt = Number(r.amount || 0);
      person.count++;
      if (r.entry_type === "receivable") person.receivable += amt;
      else if (r.entry_type === "payable") person.payable += amt;
      else if (r.entry_type === "settlement_received") person.receivable -= amt;
      else if (r.entry_type === "settlement_paid") person.payable -= amt;
    });

    const selectedLower = (selectedPerson || "").trim().toLowerCase();
    const persons = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "en"));
    container.innerHTML = persons.map((p) => {
      const net = p.receivable - p.payable;
      let statusText = "Hisaab Barabar hai";
      let isPayable = false;
      let displayAmt = 0;

      if (net > 0) {
        statusText = "Is person se lene hain";
        displayAmt = net;
      } else if (net < 0) {
        statusText = "Is person ko dene hain";
        displayAmt = Math.abs(net);
        isPayable = true;
      }

      const isSelected = Boolean(selectedLower) && p.name.toLowerCase() === selectedLower;

      return `
        <div class="person-card ${isSelected ? "selected" : ""}"
             data-person-filter="${escapeHtml(p.name)}"
             role="button"
             tabindex="0"
             title="Click karein ${escapeHtml(p.name)} ka sara hisaab filter karne ke liye">
          <div>
            <div class="person-card-name">${escapeHtml(p.name)}</div>
            <div class="person-card-status">${statusText}</div>
            <div class="person-card-sub">Current balance · ${p.count} entries</div>
          </div>
          <div>
            <div class="person-card-divider"></div>
            <div class="person-card-amount ${isPayable ? "payable-amt" : ""}">
              ${money(displayAmt)}
            </div>
            ${isSelected
              ? '<span class="person-selected-pill">✓ Filter Active (Click to clear)</span>'
              : '<span class="person-hint-pill">👉 Click karke history filter karein</span>'}
          </div>
        </div>`;
    }).join("");

    if (typeof onSelectPerson === "function") {
      container.querySelectorAll("[data-person-filter]").forEach((card) => {
        const trigger = () => onSelectPerson(card.dataset.personFilter);
        card.addEventListener("click", trigger);
        card.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            trigger();
          }
        });
      });
    }

    return map;
  }

  function renderKhataCard(row, isPrivate) {
    const typeLabels = {
      receivable: { text: "Maine diye (Lene hain)", cls: "amount-receivable" },
      payable: { text: "Is ne diye (Dene hain)", cls: "amount-payable" },
      settlement_received: { text: "Wapas mile (Khata Wapsi)", cls: "amount-neutral" },
      settlement_paid: { text: "Wapas diye (Adaigi)", cls: "amount-neutral" }
    };
    const info = typeLabels[row.entry_type] || { text: "Khata", cls: "amount-neutral" };
    const canModify = state.user && (
      (isPrivate && row.user_id === state.user.id) ||
      (!isPrivate && (row.user_id === state.user.id || row.family_id === state.user.family_id))
    );

    return `
      <div class="item-card">
        <div>
          <h4>
            ${escapeHtml(row.person_name)}
            <span class="${isPrivate ? "tag-private" : "tag-family"}">${isPrivate ? "🔒 Zaati" : "👨‍👩‍👧 Family"}</span>
          </h4>
          <span style="font-size:12px; color:var(--text-muted);">${info.text} · ${formatDateTime(row.entry_date)}</span>
          ${row.user_name ? `
            <div class="entry-audit-badge">
              👤 Entry darj ki: <strong>${escapeHtml(row.user_name)}</strong>
              <span class="role-tag-pill">${escapeHtml(row.user_role || "Member")}</span>
            </div>` : ""}
          ${row.note ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">"${escapeHtml(row.note)}"</div>` : ""}
        </div>
        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:8px;">
          <span class="item-amount ${info.cls}">${money(row.amount)}</span>
          ${canModify ? `
            <div style="display:flex; align-items:center; gap:6px;">
              <button type="button" class="btn-entry-action" data-edit-khata="${row.id}" title="Edit Karein">✏️ Edit</button>
              <button type="button" class="btn-entry-action btn-del-khata" data-del-khata="${row.id}" title="Delete Karein">🗑️ Delete</button>
            </div>` : ""}
        </div>
      </div>`;
  }

  function openEditKhata(id) {
    const row = state.khataEntries.find((r) => r.id === id);
    if (!row) return;

    $("khataEntryId").value = row.id;
    $("khataIsPrivate").value = row.is_private ? "true" : "false";
    $("khataModalTitle").textContent = "✏️ Khata Entry Edit Karein";
    $("khataSubmitBtn").textContent = "Update Karein";
    $("khataPerson").value = row.person_name || "";
    $("khataPhone").value = row.person_phone || "";
    $("khataType").value = row.entry_type;
    $("khataAmount").value = row.amount;
    $("khataNote").value = row.note || "";

    const impactBox = $("budgetImpactBox");
    if (impactBox) impactBox.style.display = "none";

    openModal("khataModal");
  }

  async function handleAddKhata(e) {
    e.preventDefault();
    const entryId = $("khataEntryId").value;
    const isPrivate = $("khataIsPrivate").value === "true";
    const person = $("khataPerson").value.trim();
    const phone = $("khataPhone").value.trim();
    const type = $("khataType").value;
    const amount = Number($("khataAmount").value);
    const note = $("khataNote").value.trim();
    const syncBudget = $("syncWithBudget")?.checked;

    try {
      if (entryId) {
        // UPDATE EXISTING ENTRY
        await api(`khata_entries?id=eq.${entryId}`, {
          method: "PATCH",
          body: JSON.stringify({
            person_name: person,
            person_phone: phone || null,
            entry_type: type,
            amount: amount,
            note: note || null,
            is_private: isPrivate
          })
        });
        toast("Khata entry update ho gayi!");
      } else {
        // INSERT NEW ENTRY
        await api("khata_entries", {
          method: "POST",
          body: JSON.stringify({
            user_id: state.user.id,
            user_name: state.user.name,
            user_role: state.user.role || "Member",
            family_id: state.user.family_id,
            is_private: isPrivate,
            person_name: person,
            person_phone: phone || null,
            entry_type: type,
            amount,
            note: note || null
          })
        });

        // AUTO ADJUST WITH HOUSEHOLD INCOME / EXPENSE IF USER CONFIRMED
        if (!isPrivate && syncBudget) {
          const isIncome = type === "payable" || type === "settlement_received"; // Pese mile hain
          await api("household_finance", {
            method: "POST",
            body: JSON.stringify({
              user_id: state.user.id,
              user_name: state.user.name,
              user_role: state.user.role || "Member",
              family_id: state.user.family_id,
              finance_type: isIncome ? "income" : "expense",
              category: `Khata Adjustment (${person})`,
              amount: amount,
              note: `Auto-sync: ${type === "payable" ? "Pese liye" : "Pese diye"}`
            })
          });
          await loadFinances();
        }

        toast(isPrivate ? "Zaati khata save ho gaya!" : "Family khata save ho gaya!");
      }

      closeModal("khataModal");
      $("khataForm").reset();
      $("khataEntryId").value = "";
      $("khataModalTitle").textContent = "Nayi Khata Entry";
      $("khataSubmitBtn").textContent = "Save Karein";
      $("budgetImpactBox").style.display = "none";
      await loadKhata();
      renderAllViews();
      triggerAutoGoogleDriveBackup();
    } catch (err) {
      alert("Save fail: " + err.message);
    }
  }

  async function deleteKhata(id) {
    if (!confirm("Kya aap yeh entry delete karna chahte hain?")) return;
    try {
      await api(`khata_entries?id=eq.${id}`, { method: "DELETE" });
      toast("Entry delete ho gayi");
      await loadKhata();
      renderAllViews();
      triggerAutoGoogleDriveBackup();
    } catch (err) {
      alert(err.message);
    }
  }

  // ----------------------------------------------------------------------------
  // KAMETI / COMMITTEE
  // ----------------------------------------------------------------------------
  function renderCommittees() {
    const list = $("kametiList");
    if (!list) return;

    if (!state.committees.length) {
      list.innerHTML = `<div class="empty-state"><p>Abhi koi committee record nahi hai.</p></div>`;
      return;
    }

    list.innerHTML = state.committees.map((com) => {
      const canDelete = com.user_id === state.user.id;
      return `
        <div class="item-card">
          <div>
            <h4 style="font-size:16px; font-weight:800;">${escapeHtml(com.name)}</h4>
            <span style="font-size:12px; color:var(--text-muted);">Shuru: ${formatDate(com.start_date)} · Duration: ${com.total_months} Mahinay</span>
            <div style="font-size:12px; color:var(--text-muted); margin-top:3px;">
              Maahana Qist: <strong style="color:var(--text-main);">${money(com.monthly_amount)}</strong> | Meri Baari: ${com.my_turn_month ? `Mahina ${com.my_turn_month}` : "Mukarrar nahi"}
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:14px;">
            <span class="item-amount" style="color:var(--accent);">${money(com.total_amount)}</span>
            ${canDelete ? `<button type="button" style="background:transparent; border:none; font-size:16px; cursor:pointer;" data-del-kameti="${com.id}" title="Delete">🗑️</button>` : ""}
          </div>
        </div>`;
    }).join("");

    list.querySelectorAll("[data-del-kameti]").forEach((btn) => {
      btn.addEventListener("click", () => deleteCommittee(btn.dataset.delKameti));
    });
  }

  async function handleAddCommittee(e) {
    e.preventDefault();
    const name = $("kametiName").value.trim();
    const total = Number($("kametiTotal").value);
    const monthly = Number($("kametiMonthly").value);
    const months = Number($("kametiMonths").value);
    const turn = $("kametiTurn").value ? Number($("kametiTurn").value) : null;
    const startDate = $("kametiStart").value;
    const note = $("kametiNote").value.trim();

    try {
      await api("committees", {
        method: "POST",
        body: JSON.stringify({
          user_id: state.user.id,
          user_name: state.user.name,
          family_id: state.user.family_id,
          name,
          total_amount: total,
          monthly_amount: monthly,
          total_months: months,
          my_turn_month: turn,
          start_date: startDate,
          note: note || null
        })
      });
      closeModal("kametiModal");
      $("kametiForm").reset();
      toast("Kameti record save ho gaya!");
      await loadCommittees();
      renderAllViews();
    } catch (err) {
      alert("Save fail: " + err.message);
    }
  }

  async function deleteCommittee(id) {
    if (!confirm("Kya aap yeh committee delete karna chahte hain?")) return;
    try {
      await api(`committees?id=eq.${id}`, { method: "DELETE" });
      toast("Kameti delete ho gayi");
      await loadCommittees();
      renderAllViews();
    } catch (err) {
      alert(err.message);
    }
  }

  // ----------------------------------------------------------------------------
  // HOUSEHOLD FINANCE
  // ----------------------------------------------------------------------------
  function renderFinances() {
    const list = $("financeList");
    if (!list) return;

    const myFamId = state.user?.family_id;
    const filtered = filterByMonth(state.finances).filter((r) => !myFamId || r.family_id === myFamId);
    if (!filtered.length) {
      list.innerHTML = `<div class="empty-state"><p>Is period me koi aamdan ya kharch nahi hai.</p></div>`;
      return;
    }

    list.innerHTML = filtered.map((row) => {
      const isInc = row.finance_type === "income";
      const canDelete = row.user_id === state.user.id;
      return `
        <div class="item-card">
          <div>
            <h4 style="font-size:16px; font-weight:800;">${escapeHtml(row.category)}</h4>
            <span style="font-size:12px; color:var(--text-muted);">${isInc ? "Aamdan (Income)" : "Kharch (Expense)"} · ${formatDateTime(row.entry_date)}</span>
            ${row.user_name ? `
              <div class="entry-audit-badge">
                👤 Entry darj ki: <strong>${escapeHtml(row.user_name)}</strong>
                <span class="role-tag-pill">${escapeHtml(row.user_role || "Member")}</span>
              </div>` : ""}
            ${row.note ? `<div style="font-size:12px; color:var(--text-muted); margin-top:4px;">"${escapeHtml(row.note)}"</div>` : ""}
          </div>
          <div style="display:flex; align-items:center; gap:14px;">
            <span class="item-amount ${isInc ? "amount-receivable" : "amount-payable"}">
              ${isInc ? "+" : "-"}${money(row.amount)}
            </span>
            ${canDelete ? `<button type="button" style="background:transparent; border:none; font-size:16px; cursor:pointer;" data-del-fin="${row.id}" title="Delete">🗑️</button>` : ""}
          </div>
        </div>`;
    }).join("");

    list.querySelectorAll("[data-del-fin]").forEach((btn) => {
      btn.addEventListener("click", () => deleteFinance(btn.dataset.delFin));
    });
  }

  async function handleAddFinance(e) {
    e.preventDefault();
    const type = $("finType").value;
    const cat = $("finCategory").value.trim();
    const amount = Number($("finAmount").value);
    const note = $("finNote").value.trim();

    try {
      await api("household_finance", {
        method: "POST",
        body: JSON.stringify({
          user_id: state.user.id,
          user_name: state.user.name,
          user_role: state.user.role || "Member",
          family_id: state.user.family_id,
          finance_type: type,
          category: cat,
          amount,
          note: note || null
        })
      });
      closeModal("financeModal");
      $("financeForm").reset();
      toast("Record save ho gaya!");
      await loadFinances();
      renderAllViews();
      triggerAutoGoogleDriveBackup();
    } catch (err) {
      alert("Save fail: " + err.message);
    }
  }

  async function deleteFinance(id) {
    if (!confirm("Kya aap yeh entry delete karna chahte hain?")) return;
    try {
      await api(`household_finance?id=eq.${id}`, { method: "DELETE" });
      toast("Entry delete ho gayi");
      await loadFinances();
      renderAllViews();
      triggerAutoGoogleDriveBackup();
    } catch (err) {
      alert(err.message);
    }
  }

  // ----------------------------------------------------------------------------
  // UI & NAVIGATION
  // ----------------------------------------------------------------------------
  function switchTab(tabId) {
    state.currentTab = tabId;
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });
    document.querySelectorAll(".view-section").forEach((sec) => {
      sec.classList.remove("active");
    });
    const target = $("view" + tabId.charAt(0).toUpperCase() + tabId.slice(1));
    if (target) target.classList.add("active");
  }

  function openModal(id) {
    const el = $(id);
    if (el) el.classList.add("active");
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.classList.remove("active");
  }

  function escapeHtml(text) {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ----------------------------------------------------------------------------
  // EVENT BINDINGS
  // ----------------------------------------------------------------------------
  function bindEvents() {
    // Theme Switcher
    $("themeToggleBtn")?.addEventListener("click", toggleTheme);

    // Month Navigation
    $("prevMonthBtn")?.addEventListener("click", () => changeMonth(-1));
    $("nextMonthBtn")?.addEventListener("click", () => changeMonth(1));
    $("allTimeBtn")?.addEventListener("click", () => {
      isAllTime = !isAllTime;
      $("allTimeBtn").style.background = isAllTime ? "var(--primary)" : "transparent";
      $("allTimeBtn").style.color = isAllTime ? "#fff" : "var(--text-main)";
      updateMonthDisplay();
      renderAllViews();
    });

    // Install Banner
    $("btnInstallApp")?.addEventListener("click", async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === "accepted") {
          $("installBanner").style.display = "none";
        }
        deferredInstallPrompt = null;
      } else {
        alert("Mobile ya Laptop browser menu se 'Install App' ya 'Add to Home Screen' select karein.");
      }
    });
    $("btnCloseInstallBanner")?.addEventListener("click", () => {
      $("installBanner").style.display = "none";
    });

    // Copy invite code on click
    $("headerInviteCode")?.addEventListener("click", () => {
      const code = $("headerInviteCode").textContent;
      if (code && code !== "------") {
        navigator.clipboard.writeText(code).then(() => toast("Family Code copy ho gaya: " + code)).catch(() => {});
      }
    });

    // Auth Tabs
    $("tabLoginBtn").addEventListener("click", () => {
      $("tabLoginBtn").classList.add("active");
      $("tabRegisterBtn").classList.remove("active");
      $("loginForm").style.display = "block";
      $("registerForm").style.display = "none";
      if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "none";
    });
    $("tabRegisterBtn").addEventListener("click", () => {
      $("tabRegisterBtn").classList.add("active");
      $("tabLoginBtn").classList.remove("active");
      $("registerForm").style.display = "block";
      $("loginForm").style.display = "none";
      if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "none";
    });

    // Forgot Password Trigger & Cancel
    $("btnForgotPwd")?.addEventListener("click", () => {
      $("loginForm").style.display = "none";
      $("registerForm").style.display = "none";
      if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "block";
      $("tabLoginBtn").classList.remove("active");
      $("tabRegisterBtn").classList.remove("active");
      if ($("loginPhone") && $("loginPhone").value && $("resetPhone") && !$("resetPhone").value) {
        $("resetPhone").value = $("loginPhone").value;
      }
    });
    $("btnCancelResetPwd")?.addEventListener("click", () => {
      if ($("forgotPasswordForm")) $("forgotPasswordForm").style.display = "none";
      $("loginForm").style.display = "block";
      $("tabLoginBtn").classList.add("active");
    });

    // Registration Family Setup Mode Tabs
    const btnNewFam = $("regModeNewFam");
    const btnJoinFam = $("regModeJoinFam");
    const secNewFam = $("sectionNewFam");
    const secJoinFam = $("sectionJoinFam");
    if (btnNewFam && btnJoinFam && secNewFam && secJoinFam) {
      btnNewFam.addEventListener("click", () => {
        btnNewFam.classList.add("active");
        btnJoinFam.classList.remove("active");
        secNewFam.style.display = "block";
        secJoinFam.style.display = "none";
        if ($("regJoinCode")) $("regJoinCode").value = "";
      });
      btnJoinFam.addEventListener("click", () => {
        btnJoinFam.classList.add("active");
        btnNewFam.classList.remove("active");
        secJoinFam.style.display = "block";
        secNewFam.style.display = "none";
        if ($("regFamilyName")) $("regFamilyName").value = "";
      });
    }

    function getSlideImage(num) {
      if (window.SLIDES_DATA && window.SLIDES_DATA[num]) {
        return window.SLIDES_DATA[num];
      }
      return `slide_preview_${num}.png`;
    }

    // Multilingual Video & Interactive Tour Controller
    const TOUR_DATA = {
      urdu: [
        { num: 1, title: "Step 1 of 7: 🏡 Nayi Family (No Code)", time: 0.0, dur: 20.4, img: getSlideImage(1) },
        { num: 2, title: "Step 2 of 7: 📊 Smart Dashboard Overview", time: 20.4, dur: 14.8, img: getSlideImage(2) },
        { num: 3, title: "Step 3 of 7: 🔒 Zaati Private Khata (100% Khufia)", time: 35.3, dur: 17.0, img: getSlideImage(3) },
        { num: 4, title: "Step 4 of 7: 👨‍👩‍👧 Family Tree & Audit Trail", time: 52.3, dur: 16.5, img: getSlideImage(4) },
        { num: 5, title: "Step 5 of 7: 💰 Ghar Ka Budget & Muqabla", time: 68.9, dur: 17.1, img: getSlideImage(5) },
        { num: 6, title: "Step 6 of 7: 🤝 Kameti Tracker & Baari", time: 86.0, dur: 13.6, img: getSlideImage(6) },
        { num: 7, title: "Step 7 of 7: 📥 1-Click Offline Backups (Excel/PDF)", time: 99.6, dur: 17.8, img: getSlideImage(7) }
      ],
      english: [
        { num: 1, title: "Step 1 of 7: 🏡 New Family Setup (No Code)", time: 0.0, dur: 16.5, img: getSlideImage(1) },
        { num: 2, title: "Step 2 of 7: 📊 Smart Central Dashboard", time: 16.6, dur: 12.3, img: getSlideImage(2) },
        { num: 3, title: "Step 3 of 7: 🔒 Private Confidential Ledger", time: 28.9, dur: 15.5, img: getSlideImage(3) },
        { num: 4, title: "Step 4 of 7: 👨‍👩‍👧 Family Tree & Shared Ledger", time: 44.4, dur: 11.4, img: getSlideImage(4) },
        { num: 5, title: "Step 5 of 7: 💰 Household Budget & Comparison", time: 55.8, dur: 12.7, img: getSlideImage(5) },
        { num: 6, title: "Step 6 of 7: 🤝 Committee Tracker", time: 68.6, dur: 9.0, img: getSlideImage(6) },
        { num: 7, title: "Step 7 of 7: 📥 Offline Backups & Settings", time: 77.7, dur: 14.4, img: getSlideImage(7) }
      ]
    };

    let tourLang = "urdu";
    let tourIndex = 0;
    let tourMode = "video"; // Default to MP4 video player for 100% reliable visuals

    const introModal = $("introVideoModal");
    const introVideo = $("introVideoElem");
    const tourAudio = $("tourAudioElem");
    const tourImg = $("tourDisplayImage");
    const tourIndicator = $("tourStepIndicator");
    const tourProgressBar = $("tourProgressBar");
    const btnPlayPause = $("btnTourPlayPause");

    function updateTourDisplay(index, seekAudio = true) {
      const list = TOUR_DATA[tourLang] || TOUR_DATA.urdu;
      if (index < 0) index = 0;
      if (index >= list.length) index = list.length - 1;
      tourIndex = index;
      const step = list[tourIndex];

      if (tourImg) {
        tourImg.src = getSlideImage(step.num);
        tourImg.onerror = () => {
          if (window.SLIDES_DATA && window.SLIDES_DATA[step.num]) {
            tourImg.src = window.SLIDES_DATA[step.num];
          } else {
            tourImg.src = `slide_preview_${step.num}.png`;
          }
        };
      }
      if (tourIndicator) {
        tourIndicator.textContent = step.title;
      }

      if (tourAudio && seekAudio) {
        tourAudio.currentTime = step.time;
        tourAudio.play().catch(() => {});
        if (btnPlayPause) btnPlayPause.textContent = "⏸️ Pause Aawaz";
      }

      // Highlight active chapter
      document.querySelectorAll(".btn-chapter-jump").forEach((btn, idx) => {
        if (idx === tourIndex) {
          btn.style.borderColor = "var(--primary)";
          btn.style.background = "var(--primary-glow)";
        } else {
          btn.style.borderColor = "var(--border)";
          btn.style.background = "var(--bg-card)";
        }
      });
    }

    function renderTourChapters(lang) {
      const container = $("chapterContainer");
      if (!container) return;
      const list = TOUR_DATA[lang] || TOUR_DATA.urdu;
      container.innerHTML = list.map((c, idx) => {
        const m = Math.floor(c.time / 60);
        const s = Math.floor(c.time % 60);
        const timeStr = `${m}:${s < 10 ? '0' : ''}${s}`;
        return `
        <button type="button" class="btn-chapter-jump" data-idx="${idx}" data-time="${c.time}" style="background: var(--bg-card); border: 1px solid var(--border); padding: 8px 10px; border-radius: 8px; text-align: left; cursor: pointer; color: var(--text-main); font-size: 12px; display: flex; align-items: center; gap: 8px;">
          <span style="font-weight: 800; color: var(--primary); font-size: 11px;">${timeStr}</span>
          <span>${c.title}</span>
        </button>
      `;}).join("");

      container.querySelectorAll(".btn-chapter-jump").forEach(btn => {
        btn.addEventListener("click", () => {
          const idx = parseInt(btn.dataset.idx || "0");
          if (tourMode === "tour") {
            updateTourDisplay(idx, true);
          } else if (introVideo) {
            const time = parseFloat(btn.dataset.time || "0");
            introVideo.currentTime = time;
            introVideo.play().catch(() => {});
          }
        });
      });
    }

    if (tourAudio) {
      tourAudio.addEventListener("timeupdate", () => {
        const cur = tourAudio.currentTime;
        const dur = tourAudio.duration || 117.5;
        if (tourProgressBar) {
          tourProgressBar.style.width = Math.min(100, (cur / dur) * 100) + "%";
        }
        const list = TOUR_DATA[tourLang] || TOUR_DATA.urdu;
        for (let i = list.length - 1; i >= 0; i--) {
          if (cur >= list[i].time) {
            if (tourIndex !== i) {
              tourIndex = i;
              if (tourImg) tourImg.src = getSlideImage(list[i].num);
              if (tourIndicator) tourIndicator.textContent = list[i].title;
              document.querySelectorAll(".btn-chapter-jump").forEach((btn, idx) => {
                if (idx === i) {
                  btn.style.borderColor = "var(--primary)";
                  btn.style.background = "var(--primary-glow)";
                } else {
                  btn.style.borderColor = "var(--border)";
                  btn.style.background = "var(--bg-card)";
                }
              });
            }
            break;
          }
        }
      });

      tourAudio.addEventListener("ended", () => {
        if (btnPlayPause) btnPlayPause.textContent = "▶️ Play Aawaz";
      });
    }

    if (btnPlayPause) {
      btnPlayPause.addEventListener("click", () => {
        if (!tourAudio) return;
        if (tourAudio.paused) {
          tourAudio.play().catch(() => {});
          btnPlayPause.textContent = "⏸️ Pause Aawaz";
        } else {
          tourAudio.pause();
          btnPlayPause.textContent = "▶️ Play Aawaz";
        }
      });
    }

    if (tourImg) {
      tourImg.style.cursor = "pointer";
      tourImg.title = "Play / Pause karne ke liye click karein";
      tourImg.addEventListener("click", () => {
        if (btnPlayPause) btnPlayPause.click();
      });
    }

    $("btnTourNext")?.addEventListener("click", () => {
      const list = TOUR_DATA[tourLang] || TOUR_DATA.urdu;
      if (tourIndex < list.length - 1) {
        updateTourDisplay(tourIndex + 1, true);
      }
    });

    $("btnTourPrev")?.addEventListener("click", () => {
      if (tourIndex > 0) {
        updateTourDisplay(tourIndex - 1, true);
      }
    });

    // View Mode Tabs: Live Interactive Tour vs MP4 Video Player
    const tabTour = $("tabModeTour");
    const tabVideo = $("tabModeVideo");
    const tourContainer = $("tourViewContainer");
    const videoContainer = $("videoViewContainer");

    if (tabTour && tabVideo && tourContainer && videoContainer) {
      tabTour.addEventListener("click", () => {
        tourMode = "tour";
        tabTour.classList.add("active");
        tabTour.style.border = "1.5px solid var(--primary)";
        tabTour.style.background = "var(--primary-glow)";
        tabTour.style.color = "var(--primary)";

        tabVideo.classList.remove("active");
        tabVideo.style.border = "1px solid var(--border)";
        tabVideo.style.background = "var(--bg-card)";
        tabVideo.style.color = "var(--text-muted)";

        tourContainer.style.display = "block";
        videoContainer.style.display = "none";
        if (introVideo) introVideo.pause();
        updateTourDisplay(tourIndex, false);
      });

      tabVideo.addEventListener("click", () => {
        tourMode = "video";
        tabVideo.classList.add("active");
        tabVideo.style.border = "1.5px solid var(--primary)";
        tabVideo.style.background = "var(--primary-glow)";
        tabVideo.style.color = "var(--primary)";

        tabTour.classList.remove("active");
        tabTour.style.border = "1px solid var(--border)";
        tabTour.style.background = "var(--bg-card)";
        tabTour.style.color = "var(--text-muted)";

        videoContainer.style.display = "block";
        tourContainer.style.display = "none";
        if (tourAudio) tourAudio.pause();
        if (btnPlayPause) btnPlayPause.textContent = "▶️ Play Aawaz";
        if (introVideo) {
          introVideo.src = tourLang === "english" ? "intro-video-english.mp4" : "intro-video-urdu.mp4";
          introVideo.load();
          introVideo.play().catch(() => {});
        }
      });
    }

    // Voiceover Language Switcher
    function setVoiceLanguage(lang) {
      tourLang = lang;
      const btnUrdu = $("btnVoiceLangUrdu");
      const btnEng = $("btnVoiceLangEnglish");
      const label = $("chapterLangLabel");

      if (lang === "urdu") {
        if (btnUrdu) {
          btnUrdu.classList.add("active");
          btnUrdu.style.border = "1.5px solid var(--primary)";
          btnUrdu.style.background = "var(--primary-glow)";
          btnUrdu.style.color = "var(--primary)";
        }
        if (btnEng) {
          btnEng.classList.remove("active");
          btnEng.style.border = "1px solid var(--border)";
          btnEng.style.background = "var(--bg-card)";
          btnEng.style.color = "var(--text-muted)";
        }
        if (label) label.textContent = "Urdu Timestamps";
        if (tourAudio) {
          const wasPlaying = !tourAudio.paused;
          tourAudio.src = "intro_voice_urdu.mp3";
          tourAudio.load();
          if (wasPlaying) {
            tourAudio.play().catch(() => {});
            if (btnPlayPause) btnPlayPause.textContent = "⏸️ Pause Aawaz";
          }
        }
        if (introVideo && tourMode === "video") {
          const wasPlaying = !introVideo.paused;
          introVideo.src = "intro-video-urdu.mp4";
          introVideo.load();
          if (wasPlaying) introVideo.play().catch(() => {});
        }
      } else {
        if (btnEng) {
          btnEng.classList.add("active");
          btnEng.style.border = "1.5px solid var(--primary)";
          btnEng.style.background = "var(--primary-glow)";
          btnEng.style.color = "var(--primary)";
        }
        if (btnUrdu) {
          btnUrdu.classList.remove("active");
          btnUrdu.style.border = "1px solid var(--border)";
          btnUrdu.style.background = "var(--bg-card)";
          btnUrdu.style.color = "var(--text-muted)";
        }
        if (label) label.textContent = "English Timestamps";
        if (tourAudio) {
          const wasPlaying = !tourAudio.paused;
          tourAudio.src = "intro_voice_english.mp3";
          tourAudio.load();
          if (wasPlaying) {
            tourAudio.play().catch(() => {});
            if (btnPlayPause) btnPlayPause.textContent = "⏸️ Pause Aawaz";
          }
        }
        if (introVideo && tourMode === "video") {
          const wasPlaying = !introVideo.paused;
          introVideo.src = "intro-video-english.mp4";
          introVideo.load();
          if (wasPlaying) introVideo.play().catch(() => {});
        }
      }
      renderTourChapters(lang);
      updateTourDisplay(tourIndex, false);
    }

    $("btnVoiceLangUrdu")?.addEventListener("click", () => setVoiceLanguage("urdu"));
    $("btnVoiceLangEnglish")?.addEventListener("click", () => setVoiceLanguage("english"));

    if (introVideo) {
      introVideo.addEventListener("timeupdate", () => {
        if (tourMode !== "video") return;
        const cur = introVideo.currentTime;
        const list = TOUR_DATA[tourLang] || TOUR_DATA.urdu;
        for (let i = list.length - 1; i >= 0; i--) {
          if (cur >= list[i].time) {
            document.querySelectorAll(".btn-chapter-jump").forEach((btn, idx) => {
              if (idx === i) {
                btn.style.borderColor = "var(--primary)";
                btn.style.background = "var(--primary-glow)";
              } else {
                btn.style.borderColor = "var(--border)";
                btn.style.background = "var(--bg-card)";
              }
            });
            break;
          }
        }
      });
    }

    const openIntroVideo = () => {
      if (introModal) {
        introModal.style.display = "flex";
        introModal.classList.add("active");
        renderTourChapters(tourLang);
        if (tourMode === "video") {
          if (introVideo) {
            introVideo.src = tourLang === "english" ? "intro-video-english.mp4" : "intro-video-urdu.mp4";
            introVideo.currentTime = 0;
            introVideo.play().catch(() => {});
          }
        } else {
          updateTourDisplay(0, true);
        }
      }
    };

    const closeIntroVideo = () => {
      if (introModal) {
        introModal.classList.remove("active");
        introModal.style.display = "none";
        if (tourAudio) {
          tourAudio.pause();
          if (btnPlayPause) btnPlayPause.textContent = "▶️ Play Aawaz";
        }
        if (introVideo) introVideo.pause();
      }
    };

    $("btnOpenIntroVideo")?.addEventListener("click", openIntroVideo);
    $("btnOpenIntroVideoBottom")?.addEventListener("click", openIntroVideo);
    $("appHeaderIntroVideoBtn")?.addEventListener("click", openIntroVideo);
    $("navIntroVideoBtn")?.addEventListener("click", openIntroVideo);
    $("btnCloseIntroVideo")?.addEventListener("click", closeIntroVideo);

    if (introModal) {
      introModal.addEventListener("click", (e) => {
        if (e.target === introModal) closeIntroVideo();
      });
    }

    renderTourChapters("urdu");

    // Toggle Password
    document.querySelectorAll(".btn-toggle-pwd").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = $(btn.dataset.target);
        if (!inp) return;
        const isPwd = inp.type === "password";
        inp.type = isPwd ? "text" : "password";
        btn.textContent = isPwd ? "Hide" : "Show";
      });
    });

    // Forms
    $("loginForm").addEventListener("submit", handleLogin);
    $("registerForm").addEventListener("submit", handleRegister);
    $("forgotPasswordForm")?.addEventListener("submit", handleResetPassword);
    $("logoutBtn").addEventListener("click", logout);
    $("btnDeleteProfile")?.addEventListener("click", handleDeleteProfile);
    $("switchFamilyForm")?.addEventListener("submit", handleSwitchFamily);

    // Nav Tabs
    document.querySelectorAll(".nav-tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    $("userAvatarChar")?.addEventListener("click", () => switchTab("settings"));

    // Khata Modals
    $("openPrivateKhataBtn")?.addEventListener("click", () => {
      $("khataEntryId").value = "";
      $("khataForm").reset();
      $("khataIsPrivate").value = "true";
      $("khataModalTitle").textContent = "🔒 Nayi Zaati Private Entry";
      $("khataSubmitBtn").textContent = "Save Karein";
      $("budgetImpactBox").style.display = "none";
      openModal("khataModal");
    });
    $("openSharedKhataBtn")?.addEventListener("click", () => {
      $("khataEntryId").value = "";
      $("khataForm").reset();
      $("khataIsPrivate").value = "false";
      $("khataModalTitle").textContent = "👨‍👩‍👧 Nayi Family Shared Entry";
      $("khataSubmitBtn").textContent = "Save Karein";
      $("budgetImpactBox").style.display = "none";
      openModal("khataModal");
    });

    $("openKametiModalBtn")?.addEventListener("click", () => openModal("kametiModal"));
    $("openFinanceModalBtn")?.addEventListener("click", () => openModal("financeModal"));
    $("btnSwitchFamilyModal")?.addEventListener("click", () => openModal("switchFamilyModal"));

    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-overlay").forEach((modal) => {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal(modal.id);
      });
    });

    $("khataForm").addEventListener("submit", handleAddKhata);
    $("kametiForm").addEventListener("submit", handleAddCommittee);
    $("financeForm").addEventListener("submit", handleAddFinance);

    // Profile Avatar & Password Change Listeners
    $("avatarFileInput")?.addEventListener("change", handleAvatarFileSelected);
    $("btnChooseAvatar")?.addEventListener("click", () => $("avatarFileInput")?.click());
    $("settingsAvatarPreview")?.addEventListener("click", () => $("avatarFileInput")?.click());
    $("btnRemoveAvatar")?.addEventListener("click", removeUserAvatar);
    $("changePasswordForm")?.addEventListener("submit", handleChangePassword);

    // Offline Mobile Backup Downloads
    $("btnDownloadBackupPdf")?.addEventListener("click", downloadBackupPdf);
    $("btnDownloadBackupExcel")?.addEventListener("click", downloadBackupExcel);
    $("btnDownloadBackupJson")?.addEventListener("click", downloadBackupJson);

    // Google Drive Auto-Backup Controls
    $("btnConnectGoogleDrive")?.addEventListener("click", connectGoogleDrive);
    $("btnGoogleDriveBackupNow")?.addEventListener("click", () => uploadBackupToGoogleDrive({ interactive: true }));
    $("btnDisconnectGoogleDrive")?.addEventListener("click", disconnectGoogleDrive);
    $("chkGoogleDriveAutoBackup")?.addEventListener("change", (e) => {
      const prefs = getGDrivePrefs();
      saveGDrivePrefs({ ...prefs, autoBackup: Boolean(e.target.checked) });
      toast(e.target.checked ? "Google Drive Auto-Backup ON ho gaya" : "Google Drive Auto-Backup OFF ho gaya");
    });

    // Dynamic prompt on Khata type change
    $("khataType")?.addEventListener("change", updateKhataBudgetPrompt);

    if ($("kametiStart")) {
      $("kametiStart").value = new Date().toISOString().slice(0, 10);
    }
  }

  function updateKhataBudgetPrompt() {
    const isPrivate = $("khataIsPrivate").value === "true";
    const box = $("budgetImpactBox");
    if (!box) return;

    if (isPrivate) {
      box.style.display = "none";
      return;
    }

    const type = $("khataType").value;
    box.style.display = "block";
    const txt = $("syncBudgetText");
    const desc = $("syncBudgetDesc");

    if (type === "receivable") {
      txt.textContent = "Ghar ke Kharch (Expenses) mein add karein?";
      desc.textContent = "Kyunke aap ne ghar ke peson se kisi ko diye hain.";
    } else if (type === "payable") {
      txt.textContent = "Ghar ki Aamdan (Income) mein add karein?";
      desc.textContent = "Kyunke kisi ne ghar ke liye pese diye hain.";
    } else if (type === "settlement_received") {
      txt.textContent = "Ghar ki Aamdan (Khata Wapsi) mein add karein?";
      desc.textContent = "Pese wapas mile hain to balance mein jama honge.";
    } else {
      txt.textContent = "Ghar ke Kharch (Khata Adaigi) mein add karein?";
      desc.textContent = "Wapas ada kiye hain to balance se minus honge.";
    }
  }

  // ----------------------------------------------------------------------------
  // OFFLINE MOBILE BACKUP GENERATORS (PDF & EXCEL WORKBOOK)
  // ----------------------------------------------------------------------------
  function downloadBackupPdf() {
    const clean = (val) => String(val || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "?").replace(/([\\()])/g, "\\$1");
    const lines = [
      "Apna Khata Advance - Complete Family & Khata Report",
      `Generated: ${new Date().toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}`,
      `Family: ${state.user?.family_name || "Family"} | Code: ${state.user?.invite_code || "-"}`,
      "",
      "--- KHATA ENTRIES (LENA-DENA) ---",
      ...state.khataEntries.map((k) => `${formatDate(k.entry_date)} | ${k.person_name} | ${k.is_private ? "[Zaati]" : "[Family]"} | ${money(k.amount)} | ${k.entry_type} | By: ${k.user_name || "Member"}`),
      "",
      "--- GHAR KA BUDGET (AAMDAN & KHARCH) ---",
      ...state.finances.map((f) => `${formatDate(f.entry_date)} | ${f.category} | ${f.finance_type === "income" ? "+Income" : "-Expense"} | ${money(f.amount)} | By: ${f.user_name || "Member"}`),
      "",
      "--- COMMITTEES / KAMETI ---",
      ...state.committees.map((c) => `${c.name} | Total: ${money(c.total_amount)} | Monthly: ${money(c.monthly_amount)} | Duration: ${c.total_months} months`)
    ];

    const wrapped = lines.flatMap((line) => {
      const text = clean(line);
      const parts = [];
      for (let i = 0; i < text.length; i += 90) parts.push(text.slice(i, i + 90));
      return parts.length ? parts : [""];
    });

    const pages = [];
    for (let i = 0; i < wrapped.length; i += 46) pages.push(wrapped.slice(i, i + 46));
    if (!pages.length) pages.push([""]);

    const objects = ["", "<< /Type /Catalog /Pages 2 0 R >>", ""];
    const fontId = 3 + pages.length * 2;
    const pageIds = [];

    pages.forEach((page, index) => {
      const pageId = 3 + index * 2;
      const contentId = pageId + 1;
      pageIds.push(`${pageId} 0 R`);
      const commands = `BT /F1 9 Tf 36 805 Td 11 TL ${page.map((line, lIdx) => `${lIdx ? "T* " : ""}(${line}) Tj`).join(" ")} ET`;
      objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`;
      objects[contentId] = `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`;
    });

    objects[2] = `<< /Type /Pages /Kids [${pageIds.join(" ")}] /Count ${pages.length} >>`;
    objects[fontId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

    let pdf = "%PDF-1.4\n";
    const offsets = [0];
    for (let id = 1; id < objects.length; id++) {
      offsets[id] = pdf.length;
      pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
    }
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objects.length; id++) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    pdf += `trailer << /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

    const blob = new Blob([pdf], { type: "application/pdf" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Apna-Khata-Report-${new Date().toISOString().slice(0, 10)}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast("PDF Report mobile mein save ho gayi!");
  }

  function downloadBackupExcel() {
    const xml = (v) => escapeHtml(v).replace(/'/g, "&apos;");

    // Khata Sheet
    const khataRows = state.khataEntries.map((k) =>
      `<Row><Cell><Data ss:Type="String">${xml(k.is_private ? "Zaati" : "Family")}</Data></Cell><Cell><Data ss:Type="String">${xml(formatDateTime(k.entry_date))}</Data></Cell><Cell><Data ss:Type="String">${xml(k.person_name)}</Data></Cell><Cell><Data ss:Type="Number">${Number(k.amount)}</Data></Cell><Cell><Data ss:Type="String">${xml(k.entry_type)}</Data></Cell><Cell><Data ss:Type="String">${xml(k.user_name || "Member")}</Data></Cell><Cell><Data ss:Type="String">${xml(k.note || "")}</Data></Cell></Row>`
    ).join("");
    const khataSheet = `<Worksheet ss:Name="Khata Lena-Dena"><Table><Row><Cell><Data ss:Type="String">Qisam</Data></Cell><Cell><Data ss:Type="String">Tareekh</Data></Cell><Cell><Data ss:Type="String">Shakhs</Data></Cell><Cell><Data ss:Type="String">Raqam</Data></Cell><Cell><Data ss:Type="String">Type</Data></Cell><Cell><Data ss:Type="String">By</Data></Cell><Cell><Data ss:Type="String">Note</Data></Cell></Row>${khataRows}</Table></Worksheet>`;

    // Budget Sheet
    const budgetRows = state.finances.map((f) =>
      `<Row><Cell><Data ss:Type="String">${xml(f.finance_type === "income" ? "Aamdan" : "Kharch")}</Data></Cell><Cell><Data ss:Type="String">${xml(formatDateTime(f.entry_date))}</Data></Cell><Cell><Data ss:Type="String">${xml(f.category)}</Data></Cell><Cell><Data ss:Type="Number">${Number(f.amount)}</Data></Cell><Cell><Data ss:Type="String">${xml(f.user_name || "Member")}</Data></Cell><Cell><Data ss:Type="String">${xml(f.note || "")}</Data></Cell></Row>`
    ).join("");
    const budgetSheet = `<Worksheet ss:Name="Ghar Ka Budget"><Table><Row><Cell><Data ss:Type="String">Qisam</Data></Cell><Cell><Data ss:Type="String">Tareekh</Data></Cell><Cell><Data ss:Type="String">Category</Data></Cell><Cell><Data ss:Type="String">Raqam</Data></Cell><Cell><Data ss:Type="String">By</Data></Cell><Cell><Data ss:Type="String">Note</Data></Cell></Row>${budgetRows}</Table></Worksheet>`;

    // Committee Sheet
    const comRows = state.committees.map((c) =>
      `<Row><Cell><Data ss:Type="String">${xml(c.name)}</Data></Cell><Cell><Data ss:Type="Number">${Number(c.total_amount)}</Data></Cell><Cell><Data ss:Type="Number">${Number(c.monthly_amount)}</Data></Cell><Cell><Data ss:Type="Number">${c.total_months}</Data></Cell><Cell><Data ss:Type="String">${xml(c.start_date)}</Data></Cell></Row>`
    ).join("");
    const comSheet = `<Worksheet ss:Name="Committees"><Table><Row><Cell><Data ss:Type="String">Naam</Data></Cell><Cell><Data ss:Type="String">Total Pool</Data></Cell><Cell><Data ss:Type="String">Monthly</Data></Cell><Cell><Data ss:Type="String">Months</Data></Cell><Cell><Data ss:Type="String">Start Date</Data></Cell></Row>${comRows}</Table></Worksheet>`;

    const workbookXml = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">${khataSheet}${budgetSheet}${comSheet}</Workbook>`;

    const blob = new Blob([workbookXml], { type: "application/vnd.ms-excel" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Apna-Khata-Workbook-${new Date().toISOString().slice(0, 10)}.xls`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast("Excel Workbook mobile mein save ho gaya!");
  }

  function buildBackupPayload() {
    return {
      appName: "Apna Khata Advance",
      exportedAt: new Date().toISOString(),
      user: state.user,
      familyMembers: state.familyMembers,
      khataEntries: state.khataEntries,
      committees: state.committees,
      finances: state.finances,
      rollovers: state.rollovers
    };
  }

  function downloadBackupJson() {
    const backupData = buildBackupPayload();
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `Apna-Khata-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast("JSON Data Backup download ho gaya!");
  }

  // ----------------------------------------------------------------------------
  // GOOGLE DRIVE AUTO-BACKUP (USER'S OWN GOOGLE SHEET - OAUTH 2.0 GIS)
  // ----------------------------------------------------------------------------
  const GDRIVE_BACKUP_FILENAME = "Apna Khata Advance Backup";
  const GDRIVE_SHEET_MIME = "application/vnd.google-apps.spreadsheet";
  const GDRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
  let gdriveTokenClient = null;
  let gdriveAccessToken = "";
  let gdriveTokenExpiresAt = 0;
  let gdriveSyncInProgress = false;

  function buildReadableBackupCsv() {
    const csvCell = (val) => {
      const s = String(val ?? "").replace(/\r?\n/g, " ");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const row = (cols) => cols.map(csvCell).join(",");
    const typeMap = {
      receivable: "Lene hain (Maine diye)",
      payable: "Dene hain (Is ne diye)",
      settlement_received: "Wapas mile",
      settlement_paid: "Wapas diye"
    };

    const lines = [];
    lines.push(row(["APNA KHATA ADVANCE - AUTO BACKUP", `User: ${state.user?.name || ""}`, `Updated: ${formatDateTime(new Date().toISOString())}`]));
    lines.push("");

    // Section 1: Khata Lena-Dena
    lines.push(row(["=== KHATA LENA-DENA (ZAATI & FAMILY) ==="]));
    lines.push(row(["Khata Qisam", "Tareekh", "Shakhs Ka Naam", "Raqam (Rs)", "Hisaab Ki Qisam", "Darj Kiya", "Note"]));
    if (state.khataEntries.length) {
      state.khataEntries.forEach((k) => {
        lines.push(row([
          k.is_private ? "Zaati (Private)" : "Family Shared",
          formatDateTime(k.entry_date),
          k.person_name || "",
          Number(k.amount || 0),
          typeMap[k.entry_type] || k.entry_type || "",
          k.user_name || "Member",
          k.note || ""
        ]));
      });
    } else {
      lines.push(row(["Koi Khata entry nahi"]));
    }

    lines.push("");

    // Section 2: Ghar Ka Budget
    lines.push(row(["=== GHAR KA BUDGET (AAMDAN & KHARCH) ==="]));
    lines.push(row(["Qisam", "Tareekh", "Category", "Raqam (Rs)", "Darj Kiya", "Note"]));
    if (state.finances.length) {
      state.finances.forEach((f) => {
        lines.push(row([
          f.finance_type === "income" ? "Aamdan (Income)" : "Kharch (Expense)",
          formatDateTime(f.entry_date),
          f.category || "",
          Number(f.amount || 0),
          f.user_name || "Member",
          f.note || ""
        ]));
      });
    } else {
      lines.push(row(["Koi Budget entry nahi"]));
    }

    lines.push("");

    // Section 3: Committees
    lines.push(row(["=== COMMITTEES (KAMETI) ==="]));
    lines.push(row(["Committee Naam", "Total Pool (Rs)", "Monthly (Rs)", "Total Months", "Start Date"]));
    if (state.committees.length) {
      state.committees.forEach((c) => {
        lines.push(row([
          c.name || "",
          Number(c.total_amount || 0),
          Number(c.monthly_amount || 0),
          Number(c.total_months || 0),
          c.start_date || ""
        ]));
      });
    } else {
      lines.push(row(["Koi Committee nahi"]));
    }

    return "\uFEFF" + lines.join("\r\n");
  }

  function gdrivePrefsKey() {
    return `apna_khata_gdrive_sheet_prefs_${state.user?.id || "guest"}`;
  }

  function getGDrivePrefs() {
    try {
      const raw = localStorage.getItem(gdrivePrefsKey());
      return raw ? JSON.parse(raw) : { linked: false, autoBackup: true, fileId: "", lastSyncedAt: "" };
    } catch {
      return { linked: false, autoBackup: true, fileId: "", lastSyncedAt: "" };
    }
  }

  function saveGDrivePrefs(nextPrefs) {
    try {
      localStorage.setItem(gdrivePrefsKey(), JSON.stringify(nextPrefs));
    } catch {}
    updateGDriveUI();
  }

  function updateGDriveUI() {
    const prefs = getGDrivePrefs();
    const badge = $("gdriveStatusBadge");
    const lastText = $("gdriveLastSyncText");
    const chk = $("chkGoogleDriveAutoBackup");
    const btnConnect = $("btnConnectGoogleDrive");
    const btnNow = $("btnGoogleDriveBackupNow");
    const linkOpen = $("linkOpenGDriveSheet");
    const btnDisconnect = $("btnDisconnectGoogleDrive");

    if (chk) chk.checked = prefs.autoBackup !== false;

    if (badge) {
      if (prefs.linked) {
        badge.textContent = "✓ Connected";
        badge.style.background = "rgba(16, 185, 129, 0.18)";
        badge.style.color = "#10b981";
      } else {
        badge.textContent = "Not Connected";
        badge.style.background = "rgba(148, 163, 184, 0.16)";
        badge.style.color = "var(--text-muted)";
      }
    }

    if (lastText) {
      lastText.textContent = prefs.lastSyncedAt
        ? `Aakhri Backup: ${formatDateTime(prefs.lastSyncedAt)}`
        : (prefs.linked ? "Connected — pehla backup ready hai." : "");
    }

    if (btnConnect) btnConnect.textContent = prefs.linked ? "☁️ Reconnect Google Drive" : "☁️ Connect Google Drive";
    if (btnNow) btnNow.style.display = prefs.linked ? "inline-flex" : "none";
    if (linkOpen) {
      if (prefs.linked && prefs.fileId) {
        linkOpen.href = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(prefs.fileId)}`;
        linkOpen.style.display = "inline-flex";
      } else {
        linkOpen.style.display = "none";
      }
    }
    if (btnDisconnect) btnDisconnect.style.display = prefs.linked ? "inline-flex" : "none";
  }

  function requestGoogleAccessToken(interactive = true) {
    return new Promise((resolve, reject) => {
      if (gdriveAccessToken && Date.now() < gdriveTokenExpiresAt - 30000) {
        resolve(gdriveAccessToken);
        return;
      }
      const clientId = config.googleDriveClientId;
      if (!clientId) {
        reject(new Error("Google Drive Client ID configured nahi hai."));
        return;
      }
      if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
        reject(new Error("Google Sign-In library load ho rahi hai — 2 second baad dobara try karein."));
        return;
      }
      gdriveTokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: GDRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          gdriveAccessToken = resp.access_token;
          gdriveTokenExpiresAt = Date.now() + Number(resp.expires_in || 3500) * 1000;
          resolve(gdriveAccessToken);
        }
      });
      gdriveTokenClient.requestAccessToken({ prompt: interactive ? "consent" : "" });
    });
  }

  async function findExistingGDriveBackupFileId(token) {
    const q = encodeURIComponent(`name='${GDRIVE_BACKUP_FILENAME}' and mimeType='${GDRIVE_SHEET_MIME}' and trashed=false`);
    const res = await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return "";
    const data = await res.json();
    return data.files && data.files.length ? data.files[0].id : "";
  }

  async function uploadBackupToGoogleDrive({ interactive = false } = {}) {
    if (gdriveSyncInProgress || !state.user) return;
    gdriveSyncInProgress = true;
    const btnNow = $("btnGoogleDriveBackupNow");
    if (btnNow && interactive) btnNow.textContent = "⏳ Uploading...";

    try {
      const token = await requestGoogleAccessToken(interactive);
      const prefs = getGDrivePrefs();
      let fileId = prefs.fileId || "";
      if (!fileId) {
        fileId = await findExistingGDriveBackupFileId(token);
      }

      const csvContent = buildReadableBackupCsv();
      const metadata = { name: GDRIVE_BACKUP_FILENAME, mimeType: GDRIVE_SHEET_MIME };
      const boundary = "apna_khata_sheet_boundary_" + Date.now();
      const multipartBody =
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: text/csv; charset=UTF-8\r\n\r\n` +
        `${csvContent}\r\n` +
        `--${boundary}--`;

      const uploadUrl = fileId
        ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id`;

      let res = await fetch(uploadUrl, {
        method: fileId ? "PATCH" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": `multipart/related; boundary=${boundary}`
        },
        body: multipartBody
      });

      // If cached fileId was deleted from Drive, create a fresh Google Sheet
      if (fileId && res.status === 404) {
        res = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": `multipart/related; boundary=${boundary}`
          },
          body: multipartBody
        });
      }

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Drive upload failed (${res.status}): ${errText.slice(0, 120)}`);
      }

      const uploaded = await res.json();
      saveGDrivePrefs({
        ...prefs,
        linked: true,
        fileId: uploaded.id || fileId,
        lastSyncedAt: new Date().toISOString()
      });

      toast("📊 Google Sheet backup save ho gaya!");
    } catch (err) {
      if (interactive) {
        toast("Google Drive backup error: " + (err.message || err));
      }
    } finally {
      gdriveSyncInProgress = false;
      if (btnNow) btnNow.textContent = "🔄 Backup Now";
    }
  }

  async function connectGoogleDrive() {
    try {
      await uploadBackupToGoogleDrive({ interactive: true });
    } catch (err) {
      toast("Google Drive connect fail: " + (err.message || err));
    }
  }

  function disconnectGoogleDrive() {
    if (!confirm("Kya aap Google Drive Auto-Backup disconnect karna chahte hain?")) return;
    if (gdriveAccessToken && window.google?.accounts?.oauth2?.revoke) {
      try { window.google.accounts.oauth2.revoke(gdriveAccessToken, () => {}); } catch {}
    }
    gdriveAccessToken = "";
    gdriveTokenExpiresAt = 0;
    saveGDrivePrefs({ linked: false, autoBackup: true, fileId: "", lastSyncedAt: "" });
    toast("Google Drive disconnect ho gaya");
  }

  function triggerAutoGoogleDriveBackup() {
    const prefs = getGDrivePrefs();
    if (!prefs.linked || prefs.autoBackup === false) return;
    uploadBackupToGoogleDrive({ interactive: false });
  }

  initTheme();
  bindEvents();
  checkExistingSession();
  updateGDriveUI();

})();
