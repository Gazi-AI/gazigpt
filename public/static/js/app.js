/**
 * GaziGPT - Ana JavaScript
 * Tüm sohbet verisi tarayıcı localStorage'da tutulur.
 */

// ─── STATE ───────────────────────────────────
const state = {
    currentChatId: null,
    isLoading: false,
    isToolExecuting: false,
    agentMode: typeof localStorage !== 'undefined' && localStorage.getItem('gazigpt_agent_mode') === 'true',
    deleteTargetId: null,
    attachedFile: null,   // { name, content }
    dataVisualization: null,
    abortController: null, // streaming iptal için
    selectedModel: 'GaziGPT', // Default model
    selectedEffort: 'no',
    activeGaziGPT: null,
    composerMode: 'normal',
    deepResearch: false,
    contextLimits: {
        'GaziGPT': 128000,
        'GaziGPT Extended': 128000,
        'GaziGPT Hyper': 384000,
    },
    // Projects State
    projects: {},
    currentProjectId: null,
    activeProjectFile: 'index.html',
    projectTab: 'code',
    projectSearchQuery: '',
    projectFilter: 'all',
};

// ─── STORAGE HELPERS ─────────────────────────
const STORAGE_KEY = 'gazigpt_chats';
const SETTINGS_KEY = 'gazigpt_settings';
const PROJECTS_KEY = 'gazigpt_projects';
const GAZI_GPT_PROFILES_KEY = 'gazigpt_profiles';

const READY_GAZIGPTS = [
    {
        id: 'scout', name: 'GaziGPT Scout', icon: '🧭', model: 'GaziGPT Hyper', effort: 'high',
        description: 'Ürün, hizmet ve fiyat araştırması yapar. Birden fazla kaynağı tarayıp seçenekleri karşılaştırır. Kanıtlayamadığı fiyat veya özellikleri kesinmiş gibi sunmaz.',
        capabilities: ['Ürün araştırma', 'Fiyat karşılaştırma', 'Kaynaklı sonuç'], researchMode: true
    },
    {
        id: 'research', name: 'GaziGPT Research', icon: '🔎', model: 'GaziGPT Hyper', effort: 'xhigh',
        description: 'Güncel konuları tarayıcı ile derinlemesine araştırır. Farklı kaynakları karşılaştırır ve sonuçlarını kaynak linkleriyle raporlar. Belirsiz bilgileri ayrıca işaretler.',
        capabilities: ['Deep Research', 'Kaynak doğrulama', 'Raporlama'], researchMode: true
    },
    {
        id: 'codelab', name: 'GaziGPT CodeLab', icon: '💻', model: 'GaziGPT Hyper', effort: 'high',
        description: 'Kod yazar, mevcut projeyi inceler ve hataları kök nedenleriyle açıklar. Dosya yapısını ve çalışma akışını dikkate alır. Uygulanabilir, temiz ve test edilebilir çözümler üretir.',
        capabilities: ['Kodlama', 'Debug', 'Refactor'], codeMode: true
    },
    {
        id: 'filelab', name: 'GaziGPT FileLab', icon: '📚', model: 'GaziGPT Extended', effort: 'high',
        description: 'PDF, Word, Excel, görsel ve metin dosyalarını analiz eder. Uzun içerikleri özetler, karşılaştırır ve yapılandırılmış çıktılar üretir. İstersen yeni dosya taslakları da hazırlar.',
        capabilities: ['Dosya analizi', 'Özetleme', 'Tablo çıkarma'], fileMode: true
    },
    {
        id: 'tutor', name: 'GaziGPT Tutor', icon: '🎓', model: 'GaziGPT', effort: 'medium',
        description: 'Konuları seviyene göre adım adım öğretir. Örnekler, mini alıştırmalar ve kısa sınavlarla öğrenmeyi pekiştirir. Takıldığın yerde anlatımı otomatik olarak sadeleştirir.',
        capabilities: ['Ders anlatımı', 'Sınav hazırlığı', 'Kişisel tempo']
    },
    {
        id: 'creative', name: 'GaziGPT Creative', icon: '✨', model: 'GaziGPT Extended', effort: 'medium',
        description: 'Fikir, hikâye, senaryo, sosyal medya metni ve görsel konseptleri geliştirir. Farklı tonlarda alternatifler sunar. Yaratıcı fikirleri uygulanabilir planlara dönüştürür.',
        capabilities: ['İçerik üretimi', 'Beyin fırtınası', 'Görsel fikir']
    }
];

function loadChatsFromStorage() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch { return {}; }
}
function saveChatsToStorage(chats) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
}
function loadProjectsFromStorage() {
    try {
        return JSON.parse(localStorage.getItem(PROJECTS_KEY)) || {};
    } catch { return {}; }
}
function saveProjectsToStorage(projects) {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
}
function loadGaziGptProfiles() {
    try {
        const profiles = JSON.parse(localStorage.getItem(GAZI_GPT_PROFILES_KEY)) || [];
        return Array.isArray(profiles) ? profiles : [];
    } catch { return []; }
}
function saveGaziGptProfiles(profiles) {
    localStorage.setItem(GAZI_GPT_PROFILES_KEY, JSON.stringify(profiles));
}

// ─── USAGE LIMIT TRACKING & STREAM ROUTING ───
function updateLimitUI() {
    const now = Date.now();
    const usage = JSON.parse(localStorage.getItem('gazigpt_usage_timestamps') || '{}');
    
    const tiers = ["GaziGPT", "GaziGPT Extended", "GaziGPT Hyper"];
    const elementIds = {
        "GaziGPT": { pct: "pctGazi", bar: "barGazi", limit: "limitGazi" },
        "GaziGPT Extended": { pct: "pctExtended", bar: "barExtended", limit: "limitExtended" },
        "GaziGPT Hyper": { pct: "pctHyper", bar: "barHyper", limit: "limitHyper" }
    };
    
    for (const tier of tiers) {
        let items = usage[tier] || [];
        // Map old timestamp-only arrays if any to object format
        items = items.map(item => typeof item === "number" ? { timestamp: item, cost: 1.0 } : item);
        // Filter last 1 hour
        items = items.filter(item => now - item.timestamp < 3600000);
        usage[tier] = items;
        
        const sumCost = items.reduce((sum, item) => sum + item.cost, 0);
        const remPercent = Math.max(0, Math.round(100 - sumCost));
        
        const ids = elementIds[tier];
        const pctEl = document.getElementById(ids.pct);
        const barEl = document.getElementById(ids.bar);
        const limitEl = document.getElementById(ids.limit);
        
        if (pctEl) pctEl.textContent = `${remPercent}%`;
        if (barEl) barEl.style.width = `${remPercent}%`;
        
        if (limitEl) {
            let tooltip = "";
            if (items.length > 0) {
                const nextReset = Math.round((items[0].timestamp + 3600000 - now) / 60000);
                tooltip = `${nextReset} dk içinde yenilenecek.`;
            } else {
                tooltip = "Limitler tamamen yenilendi.";
            }
            limitEl.setAttribute('data-tooltip', tooltip);
        }
    }
    
    localStorage.setItem('gazigpt_usage_timestamps', JSON.stringify(usage));
}

function registerUsage(modelId, provider) {
    let cost = 1.0; // default (Nvidia/OllamaSwarm)
    const p = (provider || "").toLowerCase();
    if (p === "groq" || p === "groq_proxy" || p === "yqcloud" || p === "gemini_proxy") {
        cost = 0.2; // 500 limit/hr equivalent
    } else if (p === "ollamapro" || p === "ollama.pro") {
        cost = 3.33; // 30 limit/hr equivalent
    }
    
    const usage = JSON.parse(localStorage.getItem('gazigpt_usage_timestamps') || '{}');
    if (!usage[modelId]) usage[modelId] = [];
    usage[modelId].push({ timestamp: Date.now(), cost: cost });
    localStorage.setItem('gazigpt_usage_timestamps', JSON.stringify(usage));
    updateLimitUI();
}

async function executeGaziGPTStreamDirect(params, onEvent, onError, onDone) {
    try {
        const response = await fetch('/api/chat/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(params),
            signal: params.signal
        });

        if (!response.ok) {
            // The API returns useful details as an SSE error even for HTTP
            // errors. Surface that message instead of hiding it behind a
            // generic "Server returned status ..." error.
            const errorBody = await response.text();
            let detail = '';
            for (const line of errorBody.split(/\r?\n/)) {
                if (!line.startsWith('data: ')) continue;
                try {
                    const payload = JSON.parse(line.slice(6));
                    if (payload?.message) detail = payload.message;
                } catch (_) {
                    // Ignore non-JSON SSE lines and retain the HTTP fallback.
                }
            }
            throw new Error(detail || `Server returned status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop();

            for (const line of lines) {
                if (!line.startsWith('data: ')) continue;
                const dataStr = line.slice(6).trim();
                if (!dataStr || dataStr === '[DONE]') continue;

                try {
                    const ev = JSON.parse(dataStr);
                    onEvent(ev);
                } catch (e) {
                    // Ignore JSON parse errors for incomplete chunks
                }
            }
        }
        onDone();
    } catch (err) {
        if (err.name === 'AbortError') {
            onDone();
        } else {
            onError(err);
        }
    }
}

// Initial limit calculation
document.addEventListener("DOMContentLoaded", () => {
    updateLimitUI();
    setInterval(updateLimitUI, 30000);
});

function loadSettings() {
    try {
        return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
    } catch { return {}; }
}
function saveSettingsToStorage(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

// ─── DOM HELPERS ─────────────────────────────
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const DOM = {
    sidebar: $('#sidebar'),
    chatList: $('#chatList'),
    chatMessages: $('#chatMessages'),
    emptyState: $('#emptyState'),
    messageInput: $('#messageInput'),
    sendBtn: $('#sendBtn'),
    stopBtn: $('#stopBtn'),
    agentModeToggle: $('#agentModeToggle'),
    contextMeter: $('#contextMeter'),
    charCount: $('#charCount'),
    newChatBtn: $('#newChatBtn'),
    toggleSidebar: $('#toggleSidebar'),
    searchChats: $('#searchChats'),
    plusBtn: $('#plusBtn'),
    plusDropdown: $('#plusDropdown'),
    activeModeChip: $('#activeModeChip'),
    activeModeLabel: $('#activeModeLabel'),
    clearActiveMode: $('#clearActiveMode'),
    fileInput: $('#fileInput'),
    filePreview: $('#filePreview'),
    filePreviewName: $('#filePreviewName'),
    filePreviewRemove: $('#filePreviewRemove'),
    dataVizPanel: $('#dataVizPanel'),
    dataVizClose: $('#dataVizClose'),
    dataVizSource: $('#dataVizSource'),
    dataVizLabelColumn: $('#dataVizLabelColumn'),
    dataVizValueColumn: $('#dataVizValueColumn'),
    dataVizMeta: $('#dataVizMeta'),
    dataVizChart: $('#dataVizChart'),
    dataVizTable: $('#dataVizTable'),
    // Modals
    deleteModal: $('#deleteModal'),
    confirmDelete: $('#confirmDelete'),
    cancelDelete: $('#cancelDelete'),
    settingsModal: $('#settingsModal'),
    settingsBtn: $('#settingsBtn'),
    closeSettings: $('#closeSettings'),
    saveSettingsBtn: $('#saveSettingsBtn'),
    settingsFontSize: $('#settingsFontSize'),
    fontSizeValue: $('#fontSizeValue'),
    settingsEnterSend: $('#settingsEnterSend'),
    settingsVoice: $('#settingsVoice'),
    clearAllChatsBtn: $('#clearAllChatsBtn'),
    closeSidebar: $('#closeSidebar'),
    sidebarOverlay: $('#sidebarOverlay'),
    gaziGptDashboard: $('#gaziGptDashboard'),
    navGaziGptsBtn: $('#navGaziGptsBtn'),
    readyGaziGptGrid: $('#readyGaziGptGrid'),
    customGaziGptGrid: $('#customGaziGptGrid'),
    readyGaziGptCount: $('#readyGaziGptCount'),
    createGaziGptBtn: $('#createGaziGptBtn'),
    createGaziGptModal: $('#createGaziGptModal'),
    closeCreateGaziGpt: $('#closeCreateGaziGpt'),
    cancelCreateGaziGpt: $('#cancelCreateGaziGpt'),
    saveGaziGptBtn: $('#saveGaziGptBtn'),
    createGaziGptTitle: $('#createGaziGptModal .modal-title'),
    gaziGptNameInput: $('#gaziGptNameInput'),
    gaziGptDescriptionInput: $('#gaziGptDescriptionInput'),
    gaziGptCapabilitiesInput: $('#gaziGptCapabilitiesInput'),
    gaziGptTypeInput: $('#gaziGptTypeInput'),
    multiAgentBuilder: $('#multiAgentBuilder'),
    multiAgentSelectionList: $('#multiAgentSelectionList'),
    multiAgentSelectionCount: $('#multiAgentSelectionCount'),
    gaziGptModelInput: $('#gaziGptModelInput'),
    gaziGptIntelligenceInput: $('#gaziGptIntelligenceInput'),

    // Projects Elements
    projectsDashboard: $('#projectsDashboard'),
    projectWorkspace: $('#projectWorkspace'),
    projectsSubmenu: $('#projectsSubmenu'),
    projectsArrow: $('#projectsArrow'),
    searchProjectsInput: $('#searchProjectsInput'),
    newProjectDashBtn: $('#newProjectDashBtn'),
    projectsDashContent: $('#projectsDashContent'),
    createProjectModal: $('#createProjectModal'),
    newProjectNameInput: $('#newProjectNameInput'),
    confirmCreateProjectBtn: $('#confirmCreateProjectBtn'),
    closeCreateProject: $('#closeCreateProject'),
    workspaceProjectName: $('#workspaceProjectName'),
    closeWorkspaceBtn: $('#closeWorkspaceBtn'),
    projectFileTree: $('#projectFileTree'),
    projectChatMessages: $('#projectChatMessages'),
    projectMessageInput: $('#projectMessageInput'),
    projectSendBtn: $('#projectSendBtn'),
    activeFileBadge: $('#activeFileBadge'),
    tabCodeBtn: $('#tabCodeBtn'),
    tabPreviewBtn: $('#tabPreviewBtn'),
    projectCodeContainer: $('#projectCodeContainer'),
    projectPreviewContainer: $('#projectPreviewContainer'),
    projectPreviewIframe: $('#projectPreviewIframe'),
    projectCodeBlock: $('#projectCodeBlock'),
};

// ─── INIT ────────────────────────────────────
const DEFAULT_LOGO_SRC = '/static/assets/gazigpt-logo.svg';
let logoSrc = DEFAULT_LOGO_SRC;

document.addEventListener('DOMContentLoaded', () => {
    state.projects = loadProjectsFromStorage();
    renderChatList();
    renderProjectsSubmenu();
    renderGaziGptCatalog();
    applySettings();
    setupEventListeners();
    loadLogo();
    loadVoices();
    updateContextMeter();
});

async function loadLogo() {
    try {
        const res = await fetch('/api/config');
        const data = await res.json();
        if (data.logo) {
            logoSrc = data.logo;
        }
        if (data.context_limits) {
            state.contextLimits = { ...state.contextLimits, ...data.context_limits };
            updateContextMeter();
        }
    } catch (e) { /* API geçici olarak kapalıysa yerel logo kullanılır */ }
    applyLogoToEmptyState();
}

function applyLogoToEmptyState() {
    if (!logoSrc) return;
    const logoIcon = document.querySelector('.logo-icon');
    if (logoIcon) {
        logoIcon.innerHTML = `<img src="${logoSrc}" alt="GaziGPT" onerror="this.onerror=null;this.src='${DEFAULT_LOGO_SRC}';" style="width:64px;height:64px;border-radius:14px;object-fit:cover;">`;
        logoIcon.style.background = 'transparent';
        logoIcon.style.border = 'none';
    }
}

// ─── CHAT LIST ───────────────────────────────
function getChatsSorted(filter = '') {
    const all = loadChatsFromStorage();
    let list = Object.values(all);
    if (filter) list = list.filter(c => c.title.toLowerCase().includes(filter.toLowerCase()));
    list.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    return list;
}

function renderChatList(filter = '') {
    const chats = getChatsSorted(filter);

    if (!chats.length) {
        DOM.chatList.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-muted);font-size:0.82rem;">${filter ? 'Sonuç bulunamadı' : 'Henüz sohbet yok'}</div>`;
        return;
    }

    DOM.chatList.innerHTML = chats.map(c => `
        <div class="chat-item ${c.id === state.currentChatId ? 'active' : ''}" data-id="${c.id}" onclick="selectChat('${c.id}')">
            <div class="chat-item-icon">💬</div>
            <div class="chat-item-info">
                <div class="chat-item-title">${escapeHtml(c.title)}</div>
                <div class="chat-item-date">${formatDate(c.updated_at)}</div>
            </div>
            <button class="chat-item-delete" onclick="event.stopPropagation();showDeleteModal('${c.id}')" title="Sil">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
        </div>
    `).join('');
}

// ─── CHAT CRUD (localStorage) ────────────────
function createChat() {
    state.currentChatId = null;
    showEmptyState();
    updateContextMeter();
    DOM.messageInput.focus();
}

function selectChat(chatId) {
    state.currentChatId = chatId;
    const all = loadChatsFromStorage();
    const chat = all[chatId];
    if (chat) {
        renderChatList();
        showChatView(chat.messages);
    }
    updateContextMeter();
    DOM.sidebar.classList.remove('open');
    DOM.sidebarOverlay.classList.remove('open');
}

function deleteChat(chatId) {
    const all = loadChatsFromStorage();
    delete all[chatId];
    saveChatsToStorage(all);
    if (state.currentChatId === chatId) {
        state.currentChatId = null;
        showEmptyState();
    }
    renderChatList();
    updateContextMeter();
    showToast('Sohbet silindi', 'success');
}

function clearAllChats() {
    localStorage.removeItem(STORAGE_KEY);
    state.currentChatId = null;
    showEmptyState();
    renderChatList();
    updateContextMeter();
    showToast('Tüm sohbetler silindi', 'success');
}

// ─── VIEWS ───────────────────────────────────
function showChatView(messages) {
    if (DOM.projectsDashboard) DOM.projectsDashboard.style.display = 'none';
    if (DOM.projectWorkspace) DOM.projectWorkspace.style.display = 'none';
    if (DOM.gaziGptDashboard) DOM.gaziGptDashboard.style.display = 'none';
    const inputArea = $('#inputArea');
    if (inputArea) inputArea.style.display = 'flex';

    DOM.emptyState.style.display = 'none';
    DOM.chatMessages.style.display = 'flex';
    DOM.chatMessages.style.flexDirection = 'column';
    DOM.chatMessages.innerHTML = '';
    messages.forEach(m => {
        if (!m.is_system) appendMessage(m.role, m.content, m.timestamp, false, m.agentRun);
    });
    scrollToBottom();
    updateContextMeter();
    DOM.messageInput.focus();
}

function showEmptyState() {
    if (DOM.projectsDashboard) DOM.projectsDashboard.style.display = 'none';
    if (DOM.projectWorkspace) DOM.projectWorkspace.style.display = 'none';
    if (DOM.gaziGptDashboard) DOM.gaziGptDashboard.style.display = 'none';
    const inputArea = $('#inputArea');
    if (inputArea) inputArea.style.display = 'flex';

    DOM.emptyState.style.display = 'flex';
    DOM.chatMessages.style.display = 'none';
    state.currentChatId = null;
    renderChatList();
    applyLogoToEmptyState();
}

function intelligenceLabel(level) {
    return ({ limited: 'Sınırlı', medium: 'Orta', high: 'Yüksek', xhigh: 'Çok yüksek' }[level] || 'Orta');
}

function isMultiAgentProfile(profile) {
    return profile?.multiAgent === true || profile?.type === 'multi_agent';
}

function getMultiAgentMemberIds(profile = null) {
    const ids = Array.isArray(profile?.agentIds)
        ? profile.agentIds
        : Array.isArray(profile?.agents)
            ? profile.agents.map(agent => agent.id).filter(Boolean)
            : [];
    return [...new Set(ids)].slice(0, 10);
}

function getMultiAgentTeamCount(profile = null) {
    return isMultiAgentProfile(profile)
        ? getMultiAgentMemberIds(profile).filter(id => id !== profile.id).length + 1
        : 0;
}

function renderMultiAgentSelectionList(selectedIds = [], excludeId = null) {
    if (!DOM.multiAgentSelectionList) return;
    const profiles = loadGaziGptProfiles().filter(profile => !isMultiAgentProfile(profile) && profile.id !== excludeId);
    const selected = new Set(selectedIds);
    if (!profiles.length) {
        DOM.multiAgentSelectionList.innerHTML = '<div class="multi-agent-empty">Önce en az iki normal GaziGPT oluşturmalısın. Multi Agent, bu ajanları birbirine bağlar.</div>';
    } else {
        DOM.multiAgentSelectionList.innerHTML = profiles.map(profile => `
            <label class="multi-agent-option">
                <input type="checkbox" value="${escapeAgentHTML(profile.id)}" ${selected.has(profile.id) ? 'checked' : ''}>
                <span><strong>${escapeAgentHTML(profile.name)}</strong><small>${escapeAgentHTML(profile.description || 'Özel görev ajanı')}</small></span>
            </label>
        `).join('');
        DOM.multiAgentSelectionList.querySelectorAll('input[type="checkbox"]').forEach(input => {
            input.addEventListener('change', () => {
                const checked = [...DOM.multiAgentSelectionList.querySelectorAll('input:checked')];
                if (checked.length > 10) {
                    input.checked = false;
                    showToast('En fazla 10 uzman ajan seçebilirsin; Multi Agent ayrıca Planner olarak eklenir', 'error');
                }
                updateMultiAgentSelectionCount();
            });
        });
    }
    updateMultiAgentSelectionCount();
}

function getSelectedMultiAgentIds() {
    return DOM.multiAgentSelectionList
        ? [...DOM.multiAgentSelectionList.querySelectorAll('input[type="checkbox"]:checked')].map(input => input.value).slice(0, 10)
        : [];
}

function updateMultiAgentSelectionCount() {
    if (!DOM.multiAgentSelectionCount) return;
    const count = getSelectedMultiAgentIds().length;
    DOM.multiAgentSelectionCount.textContent = `${count + 1}/11 toplam · ${count} uzman${count < 2 ? ' · en az 2 uzman' : ''}`;
}

function updateMultiAgentBuilder() {
    if (!DOM.multiAgentBuilder || !DOM.gaziGptTypeInput) return;
    DOM.multiAgentBuilder.hidden = DOM.gaziGptTypeInput.value !== 'multi_agent';
    if (!DOM.multiAgentBuilder.hidden) updateMultiAgentSelectionCount();
}

function renderGaziGptCard(profile, isCustom = false) {
    const tags = isCustom
        ? String(profile.capabilities || '').split(/[\n,]/).map(item => item.trim()).filter(Boolean).slice(0, 3)
        : (profile.capabilities || []);
    const cardContent = `
        <span class="gazi-gpt-card-icon">${escapeAgentHTML(profile.icon || '✦')}</span>
        <span class="gazi-gpt-card-body">
            <span class="gazi-gpt-card-title">${escapeAgentHTML(profile.name)}</span>
            <span class="gazi-gpt-card-description">${escapeAgentHTML(profile.description || 'Kendi kullanımına göre özelleştirilmiş GaziGPT.')}</span>
            <span class="gazi-gpt-card-capabilities">${tags.map(tag => `<span class="gazi-gpt-card-capability">${escapeAgentHTML(tag)}</span>`).join('')}</span>
            <span class="gazi-gpt-card-meta">${isMultiAgentProfile(profile) ? `Multi Agent · ${getMultiAgentTeamCount(profile)} ajan` : `${escapeAgentHTML(profile.model || 'GaziGPT')} · ${intelligenceLabel(profile.intelligence || profile.effort)}`}</span>
        </span>`;
    if (!isCustom) {
        return `<button class="gazi-gpt-card" type="button" data-gazi-gpt-id="${escapeAgentHTML(profile.id)}" data-gazi-gpt-custom="false">${cardContent}</button>`;
    }
    return `<div class="gazi-gpt-card custom-gazi-gpt-card" role="button" tabindex="0" data-gazi-gpt-id="${escapeAgentHTML(profile.id)}" data-gazi-gpt-custom="true">
        ${cardContent}
        <button class="gazi-gpt-card-menu" type="button" aria-label="${escapeAgentHTML(profile.name)} seçenekleri" aria-expanded="false">•••</button>
        <div class="gazi-gpt-card-menu-dropdown" role="menu">
            <button type="button" data-gazi-action="rename">Adını değiştir</button>
            <button type="button" data-gazi-action="delete">Sil</button>
        </div>
    </div>`;
}

function renderGaziGptCatalog() {
    if (!DOM.readyGaziGptGrid || !DOM.customGaziGptGrid) return;
    DOM.readyGaziGptGrid.innerHTML = READY_GAZIGPTS.map(profile => renderGaziGptCard(profile)).join('');
    if (DOM.readyGaziGptCount) DOM.readyGaziGptCount.textContent = `${READY_GAZIGPTS.length} uzman`;

    const customProfiles = loadGaziGptProfiles();
    DOM.customGaziGptGrid.innerHTML = customProfiles.length
        ? customProfiles.map(profile => renderGaziGptCard(profile, true)).join('')
        : `<div class="gazi-gpt-empty"><div style="font-size:2rem; margin-bottom:8px;">✦</div><div>Henüz kendi GaziGPT'n yok.</div><button class="create-gazi-gpt-btn" type="button" data-create-gazi-gpt>Şimdi bir tane oluştur</button></div>`;
}

function findGaziGptProfile(id) {
    return READY_GAZIGPTS.find(profile => profile.id === id) || loadGaziGptProfiles().find(profile => profile.id === id);
}

function serializeGaziGptProfile(profile) {
    if (!profile) return null;
    const multiAgent = isMultiAgentProfile(profile);
    const agentIds = getMultiAgentMemberIds(profile);
    const memberAgents = multiAgent
        ? agentIds.map(id => findGaziGptProfile(id)).filter(agent => agent && !isMultiAgentProfile(agent) && agent.id !== profile.id).map(agent => ({
            id: agent.id,
            name: agent.name,
            description: agent.description,
            capabilities: agent.capabilities,
            model: agent.model || 'GaziGPT',
            effort: agent.effort || 'medium',
            intelligence: agent.intelligence || agent.effort || 'medium',
            researchMode: agent.researchMode === true,
            codeMode: agent.codeMode === true,
            fileMode: agent.fileMode === true
        }))
        : [];
    const agents = multiAgent
        ? [{
            id: profile.id || 'gazi_gpt_orchestrator',
            name: profile.name || 'Multi Agent',
            description: profile.description || 'Seçilen ajanları planlayan ve çıktıları birleştiren ana ajan.',
            capabilities: profile.capabilities || 'Görev planlama, ajanlar arası koordinasyon ve sonuç sentezi',
            model: profile.model || 'GaziGPT',
            effort: profile.effort || 'medium',
            intelligence: profile.intelligence || profile.effort || 'medium',
            researchMode: profile.researchMode === true,
            codeMode: profile.codeMode === true,
            fileMode: profile.fileMode === true,
            role: 'orchestrator',
            isOrchestrator: true
        }, ...memberAgents]
        : [];
    return {
        name: profile.name,
        description: profile.description,
        capabilities: profile.capabilities,
        type: multiAgent ? 'multi_agent' : 'single',
        multiAgent,
        agentIds,
        agents,
        researchMode: profile.researchMode === true,
        codeMode: profile.codeMode === true,
        fileMode: profile.fileMode === true,
        intelligence: profile.intelligence || profile.effort || 'medium'
    };
}

function updateCurrentGaziGptLabel() {
    const currentName = document.getElementById('currentModelName');
    if (currentName) currentName.textContent = state.activeGaziGPT?.name || state.selectedModel;
}

function selectGaziGPT(profile) {
    if (!profile) return;
    state.activeGaziGPT = profile;
    state.selectedModel = profile.model || 'GaziGPT';
    state.selectedEffort = profile.effort || 'medium';
    const multiAgent = isMultiAgentProfile(profile);
    state.composerMode = multiAgent ? 'agent' : 'normal';
    state.deepResearch = false;
    state.agentMode = multiAgent;
    localStorage.setItem('gazigpt_agent_mode', String(multiAgent));
    const effortSelect = document.getElementById('effortSelect');
    if (effortSelect) {
        Array.from(effortSelect.options).forEach(option => { option.disabled = false; });
        effortSelect.value = state.selectedEffort;
    }
    document.querySelectorAll('.model-option').forEach(option => option.classList.remove('active'));
    DOM.plusBtn?.classList.toggle('active', multiAgent);
    updateActiveModeChip();
    if (DOM.agentModeToggle) {
        DOM.agentModeToggle.classList.toggle('active', multiAgent);
        DOM.agentModeToggle.setAttribute('aria-pressed', String(multiAgent));
    }
    updateCurrentGaziGptLabel();
    showEmptyState();
    closeSidebar();
    showToast(`${profile.name} seçildi`, 'success');
    DOM.messageInput?.focus();
}

function showGaziGptDashboard() {
    if (!DOM.gaziGptDashboard) return;
    DOM.emptyState.style.display = 'none';
    DOM.chatMessages.style.display = 'none';
    if (DOM.projectsDashboard) DOM.projectsDashboard.style.display = 'none';
    if (DOM.projectWorkspace) DOM.projectWorkspace.style.display = 'none';
    const inputArea = $('#inputArea');
    if (inputArea) inputArea.style.display = 'none';
    state.currentChatId = null;
    renderGaziGptCatalog();
    DOM.gaziGptDashboard.style.display = 'block';
    closeSidebar();
}

let editingGaziGptId = null;

function showCreateGaziGptModal(profile = null) {
    if (!DOM.createGaziGptModal) return;
    editingGaziGptId = profile?.id || null;
    DOM.gaziGptNameInput.value = profile?.name || '';
    DOM.gaziGptDescriptionInput.value = profile?.description || '';
    DOM.gaziGptCapabilitiesInput.value = profile?.capabilities || '';
    DOM.gaziGptTypeInput.value = isMultiAgentProfile(profile) ? 'multi_agent' : 'single';
    DOM.gaziGptModelInput.value = profile?.model || 'GaziGPT';
    DOM.gaziGptIntelligenceInput.value = profile?.intelligence || 'medium';
    renderMultiAgentSelectionList(getMultiAgentMemberIds(profile), profile?.id || null);
    updateMultiAgentBuilder();
    if (DOM.createGaziGptTitle) DOM.createGaziGptTitle.textContent = editingGaziGptId ? "GaziGPT'yi düzenle" : 'Yeni GaziGPT oluştur';
    if (DOM.saveGaziGptBtn) DOM.saveGaziGptBtn.textContent = editingGaziGptId ? 'Değişiklikleri kaydet' : "GaziGPT'yi oluştur";
    DOM.createGaziGptModal.classList.add('show');
    setTimeout(() => DOM.gaziGptNameInput?.focus(), 50);
}

function hideCreateGaziGptModal() {
    DOM.createGaziGptModal?.classList.remove('show');
    editingGaziGptId = null;
}

function saveNewGaziGpt() {
    const name = DOM.gaziGptNameInput.value.trim();
    const description = DOM.gaziGptDescriptionInput.value.trim();
    const capabilities = DOM.gaziGptCapabilitiesInput.value.trim();
    const type = DOM.gaziGptTypeInput.value;
    const agentIds = type === 'multi_agent' ? getSelectedMultiAgentIds() : [];
    const model = DOM.gaziGptModelInput.value;
    const intelligence = DOM.gaziGptIntelligenceInput.value;
    const effortByIntelligence = { limited: 'no', medium: 'medium', high: 'high', xhigh: 'xhigh' };
    if (!name || !description || !capabilities) {
        showToast('Ad, açıklama ve yetenek alanlarını doldur', 'error');
        return;
    }
    if (type === 'multi_agent' && (agentIds.length < 2 || agentIds.length > 10)) {
        showToast('Multi Agent için 2 ile 10 arasında kendi ajanını seç', 'error');
        return;
    }
    const profile = {
        id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        name, description, capabilities, model, intelligence, type,
        multiAgent: type === 'multi_agent',
        agentIds,
        effort: effortByIntelligence[intelligence] || 'medium',
        icon: '✦',
        created_at: new Date().toISOString()
    };
    const profiles = loadGaziGptProfiles();
    if (editingGaziGptId) {
        const index = profiles.findIndex(item => item.id === editingGaziGptId);
        if (index !== -1) {
            const updatedProfile = { ...profiles[index], name, description, capabilities, model, intelligence, type, multiAgent: type === 'multi_agent', agentIds, effort: profile.effort };
            profiles[index] = updatedProfile;
            saveGaziGptProfiles(profiles);
            renderGaziGptCatalog();
            hideCreateGaziGptModal();
            if (state.activeGaziGPT?.id === updatedProfile.id) {
                state.activeGaziGPT = updatedProfile;
                state.selectedModel = updatedProfile.model;
                state.selectedEffort = updatedProfile.effort;
                const updatedIsMultiAgent = isMultiAgentProfile(updatedProfile);
                state.agentMode = updatedIsMultiAgent;
                state.composerMode = updatedIsMultiAgent ? 'agent' : 'normal';
                localStorage.setItem('gazigpt_agent_mode', String(updatedIsMultiAgent));
                DOM.agentModeToggle?.classList.toggle('active', updatedIsMultiAgent);
                DOM.agentModeToggle?.setAttribute('aria-pressed', String(updatedIsMultiAgent));
                updateActiveModeChip();
                updateCurrentGaziGptLabel();
            }
            showToast('GaziGPT güncellendi', 'success');
            return;
        }
    }
    profiles.unshift(profile);
    saveGaziGptProfiles(profiles);
    renderGaziGptCatalog();
    hideCreateGaziGptModal();
    selectGaziGPT(profile);
}

function deleteCustomGaziGPT(profile) {
    if (!profile) return;
    if (!confirm(`"${profile.name}" silinsin mi?`)) return;
    let profiles = loadGaziGptProfiles().filter(item => item.id !== profile.id);
    profiles = profiles.map(item => isMultiAgentProfile(item) && getMultiAgentMemberIds(item).includes(profile.id)
        ? { ...item, agentIds: getMultiAgentMemberIds(item).filter(id => id !== profile.id) }
        : item);
    saveGaziGptProfiles(profiles);
    if (state.activeGaziGPT?.id === profile.id) {
        state.activeGaziGPT = null;
        state.selectedModel = 'GaziGPT';
        state.selectedEffort = 'no';
        updateCurrentGaziGptLabel();
        document.querySelectorAll('.model-option').forEach(option => {
            const isDefault = option.dataset.model === 'GaziGPT';
            option.classList.toggle('active', isDefault);
            const check = option.querySelector('.model-check');
            if (check) check.innerHTML = isDefault ? '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg>' : '';
        });
    }
    renderGaziGptCatalog();
    showToast('GaziGPT silindi', 'success');
}

function updateActiveModeChip() {
    if (!DOM.activeModeChip || !DOM.activeModeLabel) return;
    const labels = {
        file: 'Dosya yükle',
        data: 'Veri Görselleştir',
        image: 'Görsel Oluştur',
        agent: 'Ajan Modu',
        research: 'Deep Research'
    };
    const active = state.composerMode !== 'normal';
    DOM.activeModeChip.hidden = !active;
    DOM.activeModeLabel.textContent = active ? (labels[state.composerMode] || state.composerMode) : '';
}

function setComposerMode(mode) {
    state.composerMode = mode;
    state.deepResearch = mode === 'research';
    if (mode === 'agent' || mode === 'research') {
        state.agentMode = true;
        localStorage.setItem('gazigpt_agent_mode', 'true');
    } else if (mode === 'normal' || mode === 'image' || mode === 'file' || mode === 'data') {
        state.agentMode = false;
        localStorage.setItem('gazigpt_agent_mode', 'false');
    }
    if (DOM.agentModeToggle) {
        DOM.agentModeToggle.classList.toggle('active', state.agentMode);
        DOM.agentModeToggle.setAttribute('aria-pressed', String(state.agentMode));
    }
    DOM.plusBtn?.classList.toggle('active', mode !== 'normal');
    updateActiveModeChip();
    DOM.plusBtn?.setAttribute('aria-label', mode === 'normal'
        ? 'Daha fazla seçenek'
        : (mode === 'research'
            ? 'Deep Research açık'
            : (mode === 'file'
                ? 'Dosya yükleme açık'
                : (mode === 'data' ? 'Veri görselleştirme açık' : `${mode} modu açık`))));
    const placeholders = {
        normal: 'Mesajınızı yazın... (Shift+Enter yeni satır)',
        file: 'Dosya ekle veya mesajını yaz...',
        data: 'CSV/Excel yükle veya veriyi tarif et...',
        image: 'Oluşturmak istediğin görseli tarif et...',
        agent: 'Ajanın yapmasını istediğin görevi yaz…',
        research: 'Araştırılacak konuyu veya soruyu yaz…'
    };
    if (DOM.messageInput) DOM.messageInput.placeholder = placeholders[mode] || placeholders.normal;
    if (mode !== 'normal') {
        const modeLabel = mode === 'research'
            ? 'Deep Research'
            : (mode === 'image' ? 'Görsel oluşturma' : (mode === 'data' ? 'Veri görselleştirme' : 'Dosya yükleme'));
        showToast(`${modeLabel} hazır`, 'success');
    }
}

// ─── SEND MESSAGE (STREAMING) ────────────────
function escapeAgentHTML(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function agentToolMeta(tool, params = {}) {
    const name = tool || 'tool';
    if (name === 'browser_goto') return { icon: '↗', title: 'Siteye gidiliyor', detail: params.url || 'Web sayfası' };
    if (name === 'browser_click') return { icon: '⌁', title: 'Sayfada tıklanıyor', detail: params.selector || 'Bir öğe seçiliyor' };
    if (name === 'browser_type') return { icon: '⌨', title: 'Sayfaya yazılıyor', detail: params.text || 'Metin giriliyor' };
    if (name === 'browser_snapshot' || name === 'browser_get_text') return { icon: '◌', title: 'Sayfa okunuyor', detail: 'Güncel içerik analiz ediliyor' };
    if (name === 'search_web') return { icon: '⌕', title: 'Web aranıyor', detail: params.query || 'Arama yapılıyor' };
    if (name === 'fetch_url') return { icon: '↗', title: 'Sayfa alınıyor', detail: params.url || 'Kaynak okunuyor' };
    if (name === 'generate_chart') return { icon: '📊', title: 'Veri grafiği hazırlanıyor', detail: params.title || 'Sayısal veriler çiziliyor' };
    if (name === 'multi_agent') return { icon: '✦', title: params.agentName || 'Multi Agent', detail: params.taskTitle || 'Alt görev yürütülüyor' };
    return { icon: '✦', title: name.replace(/_/g, ' '), detail: 'Araç çalıştırılıyor' };
}

function renderAgentPanel(steps, isRunning) {
    const completed = steps.filter(step => step.status === 'done').length;
    const hasManySteps = steps.length > 5;
    const status = isRunning ? 'Çalışıyor' : 'Tamamlandı';
    const stepHTML = steps.length ? steps.map((step) => {
        const meta = agentToolMeta(step.tool, step.params);
        const stateClass = step.status || 'running';
        const marker = stateClass === 'done' ? '✓' : stateClass === 'error' ? '!' : '';
        const screenshot = step.screenshot
            ? `<details class="agent-step-preview"><summary>Görüntüyü göster</summary><img src="${escapeAgentHTML(step.screenshot)}" alt="Ajan tarayıcı görüntüsü"></details>`
            : '';
        return `<div class="agent-step ${stateClass}">
            <div class="agent-step-marker">${marker}</div>
            <div class="agent-step-content">
                <div class="agent-step-title"><span class="agent-step-icon">${meta.icon}</span><span>${escapeAgentHTML(meta.title)}</span></div>
                <div class="agent-step-detail">${escapeAgentHTML(step.detail || meta.detail)}</div>
                ${screenshot}
            </div>
        </div>`;
    }).join('') : '<div class="agent-step-empty">Görev hazırlanıyor…</div>';

    return `<details class="agent-run-card ${isRunning ? 'is-running' : 'is-complete'} ${hasManySteps ? 'has-many-steps' : ''}" ${isRunning ? 'open' : ''} aria-live="polite">
        <summary class="agent-run-header">
            <div class="agent-run-brand"><span class="agent-run-orb">✦</span><div><strong>Ajan</strong><span>${status} · ${completed}/${steps.length || 0} adım</span></div></div>
            <span class="agent-run-state"><i></i>${status}<span class="agent-run-chevron" aria-hidden="true">▾</span></span>
        </summary>
        <div class="agent-timeline">${stepHTML}</div>
        <div class="agent-run-footer"><span>${isRunning ? 'Araç adımları canlı yürütülüyor · Durdur ile kesebilirsin.' : 'Görev akışı tamamlandı.'}</span><span class="agent-step-count">${steps.length} işlem</span></div>
    </details>`;
}

function renderCaptchaControls(sessionId, message, screenshot = '') {
    const safeSessionId = escapeAgentHTML(sessionId);
    return `<div class="agent-captcha-controls" data-session-id="${safeSessionId}">
        <div class="agent-captcha-message">🛡️ ${escapeAgentHTML(message || 'CAPTCHA tespit edildi. Lütfen tarayıcıdaki doğrulamayı tamamla.')}</div>
        ${screenshot ? `<div class="agent-captcha-preview"><img src="${escapeAgentHTML(screenshot)}" alt="CAPTCHA doğrulama sayfası" draggable="false" onpointerdown="captchaPointerStart(event, this)" onpointerup="captchaPointerEnd(event, this)"></div>` : ''}
        <div class="agent-captcha-type-row"><input type="text" placeholder="Gerekirse CAPTCHA metnini buraya yaz" onkeydown="captchaTypeKey(event, this)"></div>
        <div class="agent-captcha-actions">
            <button type="button" class="agent-captcha-continue" onclick="resumeAgentCaptcha(this)">Doğrulamayı tamamladım, devam et</button>
            <button type="button" class="agent-captcha-cancel" onclick="cancelAgentCaptcha(this)">Vazgeç</button>
        </div>
    </div>`;
}

function captchaPoint(event, image) {
    const rect = image.getBoundingClientRect();
    const scaleX = (image.naturalWidth || 1280) / rect.width;
    const scaleY = (image.naturalHeight || 800) / rect.height;
    return {
        x: Math.max(0, Math.round((event.clientX - rect.left) * scaleX)),
        y: Math.max(0, Math.round((event.clientY - rect.top) * scaleY))
    };
}

function captchaPointerStart(event, image) {
    event.preventDefault();
    if (image.dataset.captchaPending === 'true') return;
    image.setPointerCapture?.(event.pointerId);
    image.dataset.captchaStart = JSON.stringify(captchaPoint(event, image));
}

async function captchaPointerEnd(event, image) {
    event.preventDefault();
    const controls = image.closest('.agent-captcha-controls');
    const sessionId = controls?.dataset.sessionId;
    if (!sessionId) return;
    if (image.dataset.captchaPending === 'true') return;
    image.dataset.captchaPending = 'true';
    const start = JSON.parse(image.dataset.captchaStart || JSON.stringify(captchaPoint(event, image)));
    const end = captchaPoint(event, image);
    try {
        const response = await fetch('/api/browser', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'captcha_pointer', sessionId, start, end })
        });
        const data = await response.json();
        const updatedImage = controls.querySelector('.agent-captcha-preview img');
        if (updatedImage && data.screenshot) updatedImage.src = data.screenshot;
    } catch (error) {
        showToast('CAPTCHA etkileşimi gönderilemedi', 'error');
    } finally {
        image.dataset.captchaPending = 'false';
    }
}

async function captchaTypeKey(event, input) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const controls = input.closest('.agent-captcha-controls');
    const sessionId = controls?.dataset.sessionId;
    if (!sessionId || !input.value) return;
    try {
        const response = await fetch('/api/browser', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'captcha_type', sessionId, text: input.value })
        });
        const data = await response.json();
        const updatedImage = controls.querySelector('.agent-captcha-preview img');
        if (updatedImage && data.screenshot) updatedImage.src = data.screenshot;
        input.value = '';
    } catch (error) {
        showToast('CAPTCHA yazısı gönderilemedi', 'error');
    }
}

async function resumeAgentCaptcha(button) {
    const controls = button?.closest('.agent-captcha-controls');
    const sessionId = controls?.dataset.sessionId;
    if (!sessionId) return;
    button.disabled = true;
    button.textContent = 'Ajan devam ediyor…';
    try {
        const response = await fetch('/api/browser', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'captcha_resume', sessionId })
        });
        if (!response.ok) throw new Error('CAPTCHA devam sinyali gönderilemedi');
        controls.innerHTML = '<div class="agent-captcha-message success">✅ Doğrulama tamamlandı, ajan devam ediyor…</div>';
    } catch (error) {
        button.disabled = false;
        button.textContent = 'Tekrar dene';
        showToast(error.message, 'error');
    }
}

function cancelAgentCaptcha(button) {
    const controls = button?.closest('.agent-captcha-controls');
    const sessionId = controls?.dataset.sessionId;
    if (!sessionId) return;
    fetch('/api/browser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'captcha_cancel', sessionId })
    }).catch(() => {});
    controls.innerHTML = '<div class="agent-captcha-message">Ajan kullanıcı tarafından durduruldu.</div>';
    if (state.abortController) state.abortController.abort();
}

async function sendMessage(sysMessageText = null, isSilent = false, isContinuation = false) {
    if (typeof sysMessageText !== 'string') {
        sysMessageText = null;
        isSilent = false;
        isContinuation = false;
    }
    state.isContinuation = isContinuation;
    const message = sysMessageText !== null ? sysMessageText : DOM.messageInput.value.trim();
    if (!message || state.isLoading) return;

    const activeProfile = state.activeGaziGPT;
    const composerMode = state.composerMode || 'normal';
    const deepResearch = state.deepResearch || composerMode === 'research' || activeProfile?.researchMode === true;
    if (deepResearch || composerMode === 'agent') {
        state.agentMode = true;
        localStorage.setItem('gazigpt_agent_mode', 'true');
    }
    // Keep the selected composer mode active until the user closes its chip.
    if (DOM.messageInput) {
        const activePlaceholders = {
            image: 'Oluşturmak istediğin görseli tarif et...',
            agent: 'Ajanın yapmasını istediğin görevi yaz…',
            research: 'Araştırılacak konuyu veya soruyu yaz…'
        };
        DOM.messageInput.placeholder = activePlaceholders[composerMode] || 'Mesajınızı yazın... (Shift+Enter yeni satır)';
    }

    if (!isSilent && /\b(ajan|agent)\b|taray[ıi]c[ıi]|browser/i.test(message)) {
        state.agentMode = true;
        localStorage.setItem('gazigpt_agent_mode', 'true');
    }

    state.isLoading = true;
    state.isToolExecuting = false;
    state.abortController = new AbortController();
    DOM.sendBtn.style.display = 'none';
    DOM.stopBtn.style.display = 'flex';
    DOM.messageInput.value = '';
    DOM.messageInput.style.height = 'auto';
    updateCharCount();

    // İlk mesajsa chat oluştur
    if (!state.currentChatId) {
        const id = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const chat = {
            id,
            title: message.slice(0, 50) + (message.length > 50 ? '...' : ''),
            messages: [],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        };
        const all = loadChatsFromStorage();
        all[id] = chat;
        saveChatsToStorage(all);
        state.currentChatId = id;
    }

    // Boş state'den çık
    if (DOM.emptyState.style.display !== 'none') {
        DOM.emptyState.style.display = 'none';
        DOM.chatMessages.style.display = 'flex';
        DOM.chatMessages.style.flexDirection = 'column';
        DOM.chatMessages.innerHTML = '';
    }

    // Kullanıcı mesajını göster ve kaydet
    const ts = new Date().toISOString();
    if (!isSilent) {
        appendMessage('user', message, ts);
    }

    const all = loadChatsFromStorage();
    const chat = all[state.currentChatId];
    if (!chat) { state.isLoading = false; DOM.sendBtn.disabled = false; return; }

    chat.messages.push({ role: 'user', content: message, timestamp: ts });
    updateContextMeter();
    if (chat.messages.length === 1) {
        chat.title = message.slice(0, 50) + (message.length > 50 ? '...' : '');
    }

    // Dosya eki
    const attachedFile = state.attachedFile;
    let fileContent = '';
    let imageAnalyzed = false;
    
    // Save image data and clear preview
    const rawImageData = attachedFile && attachedFile.isImage ? attachedFile.content : "";
    clearFileAttachment();

    // Eğer görsel eklenmişse önce analiz et (sadece GaziGPT Hyper değilse)
    if (attachedFile && attachedFile.isImage) {
        const isOllama120b = (state.selectedModel === 'GaziGPT Hyper');
        if (isOllama120b) {
            fileContent = '';
        } else {
            appendMessage('assistant', '🔍 Görsel analiz ediliyor...', undefined, true);
            try {
                const analyzeRes = await fetch('/api/analyze-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image_data: rawImageData, filename: attachedFile.name }),
                });
                const analyzeData = await analyzeRes.json();
                if (analyzeData.success) {
                    fileContent = `\n\n--- Eklenen Gorsel Analizi ---\n${analyzeData.description}\n--- Gorsel Analizi Sonu ---`;
                    imageAnalyzed = true;
                } else {
                    fileContent = `\n\n--- Gorsel analizi basarisiz: ${analyzeData.error || 'Bilinmeyen hata'} ---`;
                }
            } catch (err) {
                fileContent = `\n\n--- Gorsel analizi baglanti hatasi: ${err.message} ---`;
            }
            // Analiz mesajını kaldır
            const lastMsg = DOM.chatMessages.querySelector('.message-assistant:last-child');
            if (lastMsg && lastMsg.textContent.includes('Görsel analiz ediliyor')) {
                lastMsg.remove();
            }
        }
    } else if (attachedFile) {
        fileContent = attachedFile.content;
    }

    // Uzun süreli hafızayı localStorage'dan al
    const longTermMemory = JSON.parse(localStorage.getItem('gazigpt_long_term_memory') || '[]');

    try {
        // The current user message is added to storage above. Send it once,
        // in its enriched form below, instead of sending a raw duplicate.
        let messagesPayload = chat.messages.slice(0, -1)
            .filter(m => !m.is_system)
            .map(m => ({ role: m.role, content: m.content }));
        let fullUserMsg = message;
        if (fileContent) {
            fullUserMsg += `\n\n--- Ekli Dosya Icerigi ---\n${fileContent}\n--- Dosya Sonu ---`;
        }

        const browseIntent = /hepsiburada|trendyol|ara|bul|git|fiyat|nedir|kimdir|haber|son dakika|hava durumu|internet|web|tarayıcı|http/i.test(message);
        
        if (browseIntent && !isSilent) {
            fullUserMsg = `GÖREV: Kullanıcı şu isteği yaptı: "${message}".\n\nSen bir API sunucusu değilsin, harika bir asistansın. Görevin şu: Önce gerekli araçları (browser_goto, browser_click, browser_type vb.) KESİNLİKLE VE SADECE \`\`\`gazi_tool bloğu içinde döndür. Başka hiçbir JSON formatı (çıplak veya tek tırnak) KABUL EDİLMEZ. KULLANICIYA YALAN SÖYLEME VEYA SAHTE BİLGİ ÜRETMEYE ÇALIŞMA. Sen aracı çağırdığında sistem senin için aracı çalıştırıp sonucu sana getirecektir. Bu yüzden sadece aracı çağır ve dur! Cevabında aracı çağırdığını belirten kısa bir cümle de kullanabilirsin. Örnek format:\n\`\`\`gazi_tool\n{"tool": "browser_goto", "params": {"url": "https://example.com"}}\n\`\`\``;
            
            const fewShotExamples = [
                { role: "user", content: "Ajan modunu kullanarak Trendyol'da gaming mouse ara" },
                { role: "assistant", content: "Elbette, senin için Trendyol'da gaming mouse arıyorum!\n```gazi_tool\n{\n  \"tool\": \"browser_goto\",\n  \"params\": {\n    \"url\": \"https://www.trendyol.com/sr?q=gaming+mouse\"\n  }\n}\n```" }
            ];
            
            messagesPayload.push(...fewShotExamples);
        }

        if (activeProfile) {
            fullUserMsg = `[GAZIGPT PROFİLİ]
Asistan adı: ${activeProfile.name}
Uzmanlık alanı: ${activeProfile.description}
Uygulaması gereken yetenekler ve üslup:
${activeProfile.capabilities}
Bu profil, kullanıcının isteğine cevap verirken kullanılacak çalışma rolüdür.

[KULLANICI İSTEĞİ]
${fullUserMsg}`;
        }

        if (activeProfile?.codeMode) {
            fullUserMsg = `[CODELAB MODU]
Kod isteği geldiğinde önce mevcut dosya/proje bağlamını incele. Çözümü doğrudan uygulanabilir kod, dosya yolu ve test adımlarıyla ver. Bir hata varsa yalnızca semptomu değil kök nedeni açıkla; değişiklikten sonra hangi kontrolün yapılacağını yaz.

${fullUserMsg}`;
        }

        if (activeProfile?.fileMode) {
            fullUserMsg = `[FILELAB MODU]
Ekli dosyanın tamamını mümkün olduğunca incele. Cevabını dosyadaki kanıta dayandır; dosyada olmayan bilgileri uydurma. Uzun belgelerde bölüm, sayfa veya çalışma sayfası adlarını belirterek yapılandırılmış bir özet çıkar.

${fullUserMsg}`;
        }

        if (activeProfile?.id === 'tutor') {
            fullUserMsg = `[TUTOR MODU]
Konuyu kullanıcının seviyesine göre açıkla. Önce kısa bir sezgisel anlatım, sonra somut bir örnek ve en sonda kullanıcının kendi başına deneyebileceği küçük bir alıştırma ver. Kullanıcı zorlanırsa anlatımı sadeleştir; cevabı gereksiz akademik jargonla doldurma.

${fullUserMsg}`;
        }

        if (activeProfile?.id === 'creative') {
            fullUserMsg = `[CREATIVE MODU]
En az üç farklı yaratıcı yaklaşım üret. Her yaklaşımın tonunu ve kullanım amacını belirt; en güçlü seçeneği neden önerdiğini kısaca açıkla. Kullanıcı doğrudan kullanılabilir bir metin, fikir veya taslak istiyorsa sonucu tamamlanmış hâliyle ver.

${fullUserMsg}`;
        }

        if (composerMode === 'data') {
            fullUserMsg = `[VERİ GÖRSELLEŞTİRME MODU]
            Kullanıcının verdiği, önceki asistan mesajındaki tabloda bulunan veya araçlardan topladığın sayısal verileri doğrula. Kullanıcı "bu verileri görselleştir" diyorsa önceki mesajdaki tabloyu tekrar isteme; aynı veriyi kullanarak generate_chart aracını mutlaka çağır. Uygun olduğunda generate_chart aracını kullan; etiketleri ve değerleri kaynaktan çıkar, tahmin etme. Grafik model tarafından resim olarak değil, matematiksel verilerden oluşturulmalıdır. Birden fazla model ve benchmark karşılaştırıyorsan benchmark adlarını labels, her modeli ayrı datasets serisi olarak gönder; tek bir toplam skor çifti üretme. Eksik verileri null bırak.

${fullUserMsg}`;
        }

        if (deepResearch) {
            fullUserMsg = `[DEEP RESEARCH MODU]
Bu isteği Perplexity benzeri kaynaklı bir araştırma görevi olarak ele al. Önce tarayıcı ve arama araçlarıyla güncel, güvenilir ve birbirinden bağımsız kaynaklar bul. Önemli iddiaları en az iki kaynakla karşılaştır; kaynak erişilemiyorsa bunu belirt. Nihai cevapta kullanılan kaynakların doğrudan URL'lerini ve hangi iddiayı desteklediklerini listele. Tahmin, eski bilgi veya doğrulanmamış fiyat/özellik uydurma.

${fullUserMsg}`;
        } else if (composerMode === 'image') {
            fullUserMsg = `[GÖRSEL OLUŞTURMA MODU]
Kullanıcı görsel istiyor. generate_image aracını kullan ve görsel üretmeden düz metinle cevap verme.

${fullUserMsg}`;
        }

        // Do not carry the old development Trendyol few-shot task into real
        // agent requests. It can make the model execute a previous task.
        messagesPayload = messagesPayload.filter(item => item.content !== "Ajan modunu kullanarak Trendyol'da gaming mouse ara" && !String(item.content || '').includes('https://www.trendyol.com/sr?q=gaming+mouse'));
        messagesPayload.push({ role: "user", content: fullUserMsg });

        hideTypingIndicator();

        let continuationBaseHTML = '';
        if (state.isContinuation) {
            const msgs = DOM.chatMessages.querySelectorAll('.message-assistant');
            if (msgs.length > 0) {
                const lastBody = msgs[msgs.length - 1].querySelector('.message-body');
                if (lastBody) {
                    continuationBaseHTML = lastBody.innerHTML
                        .replace(/<span class="stream-cursor">[\s\S]*?<\/span>/g, '')
                        .trim();
                }
            }
        }

        // Streaming mesaj kutusu oluştur
        let msgDiv = createStreamingMessage(ts);
        let bodyEl = msgDiv.querySelector('.message-body');
        let fullText = '';
        let finalText = '';
        let suffixHTML = '';
        let prefixHTML = '';
        let hasGeneratedChart = false;
        let agentScreenHTML = '';
        const agentSteps = [];
        let hasError = false;
        let lastToolResultText = null;

        function renderBodyContent(txt) {
            let renderedText = renderMarkdown(formatThinkTags(txt));
            let finalScreenHTML = agentScreenHTML;
            const isBrowserAgent = agentScreenHTML.includes('apple-agent-screen') && !agentScreenHTML.includes('agent-run-card');
            
            if (state.isToolExecuting && agentScreenHTML && isBrowserAgent) {
                if (txt.trim().length > 0) {
                    const tooltipHTML = `
                        <!-- Dynamic Tooltip -->
                        <div style="position: absolute; top: 40%; left: 40%; z-index: 10; display: flex; flex-direction: column; align-items: flex-start; animation: float 3s ease-in-out infinite; pointer-events: none;">
                            <svg width="24" height="36" viewBox="0 0 24 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0px 2px 4px rgba(0,0,0,0.4)); margin-bottom: -5px; margin-left: -5px; transform: rotate(-15deg);">
                                <path d="M2.5 2.5L16.5 16.5L10.5 18.5L14.5 26.5L11.5 28.5L7.5 20.5L2.5 25.5V2.5Z" fill="black" stroke="white" stroke-width="2" stroke-linejoin="round"/>
                            </svg>
                            <div style="background: rgba(255,255,255,0.95); color: #0f172a; padding: 10px 14px; border-radius: 12px; border-top-left-radius: 2px; font-size: 0.85rem; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.2); max-width: 300px; line-height: 1.4;">
                                ${renderedText}
                            </div>
                        </div>
                    `;
                    finalScreenHTML = agentScreenHTML.replace(/<\/div>\s*<\/div>\s*$/, tooltipHTML + '\n</div>\n</div>');
                    renderedText = ''; 
                }
            }
            return (continuationBaseHTML ? continuationBaseHTML + "\\n\\n" : "") + (prefixHTML ? prefixHTML + "\\n\\n" : "") + (finalScreenHTML ? finalScreenHTML + "\\n\\n" : "") + renderedText + (suffixHTML ? "\\n\\n" + suffixHTML : "");
        }

        await executeGaziGPTStreamDirect({
            messages: messagesPayload,
            message: message,
            file_content: fileContent,
            image_data: rawImageData,
            image_ratio: document.getElementById('imageRatio')?.value || '1:1',
            model: state.selectedModel,
            agent: state.agentMode || deepResearch,
            deep_research: deepResearch,
            effort: deepResearch ? 'xhigh' : state.selectedEffort,
            gazi_gpt_profile: serializeGaziGptProfile(activeProfile),
            long_term_memory: longTermMemory,
            signal: state.abortController.signal
        }, (ev) => {
            if (ev.type === 'multi_agent_start') {
                state.isToolExecuting = true;
                agentSteps.push({
                    tool: 'multi_agent',
                    params: {
                        taskId: '__planning__',
                        agentId: ev.planner?.id,
                        agentName: ev.planner?.name || 'Planner',
                        taskTitle: 'Görevi alt görevlere bölüyor'
                    },
                    status: 'running',
                    detail: 'Görev planlanıyor ve uzmanlara dağıtılıyor'
                });
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'multi_agent_plan') {
                const planningStep = agentSteps.find(item => item.tool === 'multi_agent' && item.params?.taskId === '__planning__');
                if (planningStep) {
                    planningStep.status = 'done';
                    planningStep.detail = `${(ev.tasks || []).length} alt görev atandı`;
                }
                (ev.tasks || []).forEach(task => {
                    const existing = agentSteps.find(item => item.tool === 'multi_agent' && item.params?.taskId === task.id);
                    if (existing) return;
                    agentSteps.push({
                        tool: 'multi_agent',
                        params: {
                            taskId: task.id,
                            agentId: task.agentId,
                            agentName: task.agentName,
                            taskTitle: task.title
                        },
                        status: task.dependsOn?.length ? 'pending' : 'running',
                        detail: task.dependsOn?.length ? 'Bağımlı ajan çıktıları bekleniyor' : 'Sırada'
                    });
                });
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'multi_agent_turn') {
                let step = [...agentSteps].reverse().find(item => item.tool === 'multi_agent' && item.params?.taskId === ev.taskId);
                if (!step && ev.taskId) {
                    step = {
                        tool: 'multi_agent',
                        params: { taskId: ev.taskId, agentId: ev.agentId, agentName: ev.agentName, taskTitle: ev.taskTitle },
                        status: 'running',
                        detail: 'Alt görev başlatılıyor'
                    };
                    agentSteps.push(step);
                }
                if (step) {
                    step.status = ev.status === 'done' ? 'done' : ev.status === 'error' ? 'error' : 'running';
                    step.detail = ev.status === 'done'
                        ? (ev.preview || 'Görüş tamamlandı')
                        : ev.status === 'error'
                            ? (ev.preview || 'Ajan yanıt veremedi')
                            : ev.status === 'waiting'
                                ? `${ev.waitingFor || 'Başka bir ajan'} ajanından veri bekleniyor`
                                : (ev.detail || 'Bu ajan kendi alt görevinde çalışıyor');
                    if (ev.taskTitle) step.params.taskTitle = ev.taskTitle;
                    if (ev.agentName) step.params.agentName = ev.agentName;
                }
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'multi_agent_done') {
                state.isToolExecuting = true;
                (ev.tasks || []).forEach(task => {
                    const step = agentSteps.find(item => item.tool === 'multi_agent' && item.params?.taskId === task.id);
                    if (!step) return;
                    step.status = task.state === 'error' ? 'error' : task.state === 'done' ? 'done' : 'running';
                    step.detail = task.state === 'error' ? 'Alt görev tamamlanamadı' : task.state === 'done' ? 'Alt görev tamamlandı' : 'Alt görev akışı sürüyor';
                });
                agentSteps.filter(step => step.tool === 'multi_agent' && step.status === 'running').forEach(step => {
                    step.status = ev.error ? 'error' : 'done';
                    step.detail = ev.error || 'Alt görev akışı tamamlandı';
                });
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'agent_start') {
                state.isToolExecuting = true;
                agentSteps.push({ tool: 'agent', status: 'running', detail: ev.message || 'Görev planlanıyor' });
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'chunk') {
                const chunk = ev.content || '';
                fullText += chunk;
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'extended_phase') {
                const phaseId = ev.phase || '';
                const phaseLabel = ev.label || '⏳ İşleniyor...';
                const phaseColors = {
                    meta_prompt: '#e879f9',
                    semantic_memory: '#a78bfa',
                    memory: '#8b5cf6',
                    thinking: '#f59e0b',
                    ensemble: '#06b6d4',
                    synthesis: '#10b981',
                    verification: '#22c55e',
                };
                const color = phaseColors[phaseId] || '#6366f1';
                
                const prevPhase = bodyEl.querySelector('.extended-phase-active');
                if (prevPhase) {
                    prevPhase.classList.remove('extended-phase-active');
                    prevPhase.querySelector('.phase-spinner')?.remove();
                    const checkMark = document.createElement('span');
                    checkMark.style.cssText = 'color:#22c55e;margin-right:6px;';
                    checkMark.textContent = '✓ ';
                    prevPhase.prepend(checkMark);
                    prevPhase.style.opacity = '0.6';
                }
                
                if (phaseId === 'synthesis') {
                    bodyEl.querySelectorAll('.extended-phase-indicator').forEach(el => el.remove());
                }
                
                if (phaseId !== 'synthesis' && phaseId !== 'verification') {
                    const phaseEl = document.createElement('div');
                    phaseEl.className = 'extended-phase-indicator extended-phase-active';
                    phaseEl.style.cssText = `
                        display:flex; align-items:center; gap:10px; padding:10px 16px;
                        background:${color}15; border-left:3px solid ${color};
                        border-radius:0 10px 10px 0; margin:4px 0; font-size:0.88rem;
                        color:${color}; animation:fadeIn 0.3s ease;
                    `;
                    phaseEl.innerHTML = `
                        <div class="phase-spinner" style="width:16px;height:16px;border:2px solid ${color}40;border-top-color:${color};border-radius:50%;animation:tool-spin 0.7s linear infinite;"></div>
                        <span>${phaseLabel}</span>
                    `;
                    bodyEl.appendChild(phaseEl);
                }
                scrollToBottom();

            } else if (ev.type === 'captcha_detected') {
                const runningCaptchaStep = [...agentSteps].reverse().find(step => step.status === 'running');
                if (runningCaptchaStep) runningCaptchaStep.detail = ev.message || 'CAPTCHA nedeniyle alternatif kaynağa geçiliyor.';
                agentScreenHTML = renderAgentPanel(agentSteps, true);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'captcha_required') {
                state.isToolExecuting = true;
                agentScreenHTML = renderAgentPanel(agentSteps, true).replace('</details>', `${renderCaptchaControls(ev.sessionId, ev.message, ev.screenshot || '')}</details>`);
                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'agent_screen' || ev.type === 'tool_start') {
                state.isToolExecuting = true;
                const tools = ev.tools || [ev.tool];
                const toolName = tools[0] || 'Araç';
                
                if (ev.type === 'agent_screen' && ev.result && ev.result.text) {
                    lastToolResultText = ev.result.text;
                }

                if (ev.type === 'tool_start') {
                    // The model's narration before a tool call is progress
                    // text, not the final answer. Keep it in the agent
                    // timeline instead of flooding the chat bubble.
                    fullText = '';
                    suffixHTML = '';
                    lastToolResultText = null;
                    tools.forEach((tool) => {
                        const meta = agentToolMeta(tool, ev.params || {});
                        agentSteps.push({ tool, params: ev.params || {}, status: 'running', detail: ev.recentText || meta.detail });
                    });
                } else if (ev.type === 'agent_screen') {
                    const existingStep = [...agentSteps].reverse().find(step => step.tool === toolName && step.status === 'running');
                    const detail = ev.recentText || ev.result?.text || agentToolMeta(toolName, ev.params || {}).detail;
                    if (existingStep) {
                        existingStep.status = ev.result?.error ? 'error' : 'done';
                        existingStep.detail = detail;
                        existingStep.screenshot = ev.result?.screenshot || '';
                    } else {
                        agentSteps.push({ tool: toolName, params: ev.params || {}, status: ev.result?.error ? 'error' : 'done', detail, screenshot: ev.result?.screenshot || '' });
                    }
                }
                
                if (toolName.startsWith('browser_') || toolName === 'fetch_url' || toolName === 'download_file') {
                    const isFinal = ev.type === 'agent_screen';
                    const screenshotBase64 = ev.result?.screenshot || '';
                    const params = ev.params || {};
                    const recentText = ev.recentText || "Aracı çalıştırıyorum...";
                    
                    let actionText = "İnternette geziniliyor";
                    let icon = "🌐";
                    if (toolName === 'browser_goto') { actionText = `Gidiliyor: ${params.url || 'Web Sitesi'}`; icon = "🌐"; }
                    else if (toolName === 'browser_click') { actionText = `Tıklanıyor: ${params.selector || 'Element'}`; icon = "🖱️"; }
                    else if (toolName === 'browser_type') { actionText = `Yazılıyor: "${params.text || ''}"`; icon = "⌨️"; }
                    else if (toolName === 'search_web') { actionText = `Aranıyor: ${params.query || ''}`; icon = "🔍"; }
                    
                    const imgContent = isFinal && screenshotBase64 
                        ? `<img src="${screenshotBase64}" style="width: 100%; display: block; border-radius: 8px;" alt="Browser" />` 
                        : isFinal && ev.result?.error
                        ? `<div style="height: 200px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(220,38,38,0.1); border-radius: 8px; border: 1px solid rgba(220,38,38,0.3); color: #f87171; text-align: center; padding: 10px;">
                               <span style="font-size: 2rem; margin-bottom: 8px;">⚠️</span>
                               <span style="font-size: 0.85rem; font-weight: 600;">Bağlantı Hatası</span>
                               <span style="font-size: 0.75rem; opacity: 0.8; margin-top: 4px; word-break: break-all;">${ev.result.error}</span>
                           </div>`
                        : `<div style="height: 200px; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.2); border-radius: 8px;">
                               <div class="tool-spinner" style="width:24px;height:24px;border:3px solid rgba(255,255,255,0.2);border-top-color:#fff;border-radius:50%;animation:tool-spin 1s linear infinite;"></div>
                           </div>`;

                    agentScreenHTML = `
                        <div class="apple-agent-screen" style="margin: 16px 0; padding: 16px; background: rgba(20,20,24,0.6); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 400px;">
                            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 12px; color: #e2e8f0; font-size: 0.95rem; font-weight: 500;">
                                <span style="font-size: 1.1rem;">${icon}</span>
                                <span>${actionText}</span>
                            </div>
                            <div style="position: relative; background: #000; border-radius: 12px; padding: 8px; border: 1px solid rgba(255,255,255,0.05); box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
                                ${imgContent}
                                
                                ${!isFinal ? `
                                <!-- Fake Mouse Cursor & Chat Bubble -->
                                <div style="position: absolute; top: 40%; left: 40%; z-index: 10; display: flex; flex-direction: column; align-items: flex-start; animation: float 3s ease-in-out infinite; pointer-events: none;">
                                    <svg width="24" height="36" viewBox="0 0 24 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0px 2px 4px rgba(0,0,0,0.4)); margin-bottom: -5px; margin-left: -5px; transform: rotate(-15deg);">
                                        <path d="M2.5 2.5L16.5 16.5L10.5 18.5L14.5 26.5L11.5 28.5L7.5 20.5L2.5 25.5V2.5Z" fill="black" stroke="white" stroke-width="2" stroke-linejoin="round"/>
                                    </svg>
                                    <div style="background: rgba(255,255,255,0.95); color: #0f172a; padding: 10px 14px; border-radius: 12px; border-top-left-radius: 2px; font-size: 0.85rem; font-weight: 500; box-shadow: 0 4px 12px rgba(0,0,0,0.2); max-width: 250px; line-height: 1.4;">
                                        ${recentText}
                                    </div>
                                </div>
                                ` : ''}
                                
                                ${isFinal ? '' : `
                                <div style="position:absolute; bottom:15px; right:15px; background:rgba(0,0,0,0.7); padding:4px 8px; border-radius:6px; font-size:0.7rem; color:#10b981; display:flex; align-items:center; gap:5px; font-weight: 600;">
                                    <div style="width:8px; height:8px; background:#10b981; border-radius:50%; animation: pulse 1s infinite;"></div> ÇALIŞIYOR
                                </div>`}
                            </div>
                        </div>
                    `;
                } else if (ev.type === 'tool_start') {
                    if (tools.includes('generate_image')) {
                        bodyEl.innerHTML = `
                            <div class="image-generating-box">
                                <div class="image-gen-shimmer"></div>
                                <div class="image-gen-content">
                                    <div class="image-gen-spinner"></div>
                                    <div class="image-gen-text">🎨 Görsel Üretiliyor...</div>
                                    <div class="image-gen-hint">Lütfen Bekleyin (Yaklaşık 10-20 saniye)</div>
                                </div>
                            </div>
                        `;
                    } else if (tools.includes('generate_video')) {
                        bodyEl.innerHTML = `
                            <div class="video-generating-box">
                                <div class="video-gen-shimmer"></div>
                                <div class="video-gen-content">
                                    <div class="video-gen-spinner"></div>
                                    <div class="video-gen-text">🎬 Video Üretiliyor...</div>
                                    <div class="video-gen-hint">Kuyruğa katılım bekleniyor...</div>
                                </div>
                            </div>
                        `;
                    } else {
                        bodyEl.innerHTML = `
                            <div class="tool-status" style="display:flex;align-items:center;gap:10px;padding:12px 16px;background:rgba(99,102,241,0.08);border-radius:12px;margin:4px 0;">
                                <div class="tool-spinner" style="width:20px;height:20px;border:2.5px solid rgba(99,102,241,0.2);border-top-color:rgb(99,102,241);border-radius:50%;animation:tool-spin 0.8s linear infinite;"></div>
                                <span style="color:var(--text-secondary);font-size:0.9rem;">🔧 ${tools.length || 1} araç çalıştırılıyor...</span>
                            </div>
                        `;
                    }
                }

                agentScreenHTML = renderAgentPanel(agentSteps, state.isToolExecuting);
                
                if (agentScreenHTML) {
                    let textToRender = stripGaziToolPayloads(fullText);
                    textToRender = textToRender.replace(/`?\{\s*"tool"\s*:\s*"[^"]+"\s*,\s*"params"\s*:[\s\S]*?\}\s*\}`?/g, '');
                    const incompleteMatch = textToRender.match(/```(?:gazi_tool|json)?\s*(?:\{[^]*?)?$/);
                    if (incompleteMatch) textToRender = textToRender.substring(0, incompleteMatch.index);
                    
                    bodyEl.innerHTML = renderBodyContent(textToRender) + '<span class="stream-cursor">▊</span>';
                }
                scrollToBottom();

            } else if (ev.type === 'tool_done') {
                state.isToolExecuting = false;
                const toolNames = ev.tools || [];
                const toolResults = ev.results || [];

                toolNames.forEach((tool) => {
                    const step = [...agentSteps].reverse().find(item => item.tool === tool && item.status === 'running');
                    if (step) {
                        step.status = 'done';
                        step.detail = 'İşlem tamamlandı';
                    }
                });
                if (agentSteps.length) agentScreenHTML = renderAgentPanel(agentSteps, false);
                
                let toolBadges = '';
                toolNames.forEach(t => {
                    let icon = '🔧';
                    if (t === 'generate_image') icon = '🎨';
                    if (t === 'generate_chart') icon = '📊';
                    if (t === 'generate_video') icon = '🎬';
                    toolBadges += `<span class="tool-badge" style="display:inline-flex;align-items:center;gap:4px;padding:4px 10px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.08);border-radius:20px;font-size:0.8rem;color:var(--text-secondary);">${icon} ${t}</span>`;
                });

                const imgRes = toolResults.find(r => r.tool === 'generate_image');
                const vidRes = toolResults.find(r => r.tool === 'generate_video');

                if (imgRes?.result?.image_url && !vidRes) {
                    const proxyUrl = imgRes.result.image_url;
                    const uid = 'img_' + Math.random().toString(36).substring(2, 9);
                    prefixHTML += `
<div class="generated-image-container">
    <div id="loader_${uid}" class="image-generating-box" style="margin:0; max-width:none; border:none; border-radius:0; border-bottom:1px solid rgba(255,255,255,0.06);">
        <div class="image-gen-shimmer"></div>
        <div class="image-gen-content">
            <div class="image-gen-spinner"></div>
            <div class="image-gen-text">🎨 Görsel Yükleniyor...</div>
        </div>
    </div>
    <img id="img_${uid}" src="${proxyUrl}" alt="Generated Image" loading="eager" style="display:none;" onload="document.getElementById('loader_${uid}').style.display='none'; this.style.display='block';">
    <div class="generated-image-actions">
        <button onclick="openImageLightbox(document.getElementById('img_${uid}').src)" class="btn-fullscreen">🔍 Tam Ekran</button>
        <button onclick="downloadImage(document.getElementById('img_${uid}').src, 'gorsel.png')" class="btn-download">💾 İndir</button>
    </div>
</div>\n\n`;
                }

                const chartRes = toolResults.find(r => r.tool === 'generate_chart');
                if (chartRes?.result) {
                    if (!chartRes.result.chartBlocked) hasGeneratedChart = true;
                    // The SVG chart is the canonical visualization. Remove any
                    // fallback Markdown image emitted by the model so a broken
                    // remote image cannot appear beside the real chart.
                    fullText = fullText.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
                    prefixHTML += `${renderGeneratedChartMarkup(chartRes.result)}\n\n`;
                }

                if (vidRes) {
                    const uid = 'vid_' + Math.random().toString(36).substring(2, 9);
                    prefixHTML += `
<div class="generated-video-container" id="container_${uid}">
    <div id="loader_${uid}" class="video-generating-box" style="margin:0; max-width:none; border:none; border-radius:0; border-bottom:1px solid rgba(255,255,255,0.06);">
        <div class="video-gen-shimmer"></div>
        <div class="video-gen-content">
            <div class="video-gen-spinner"></div>
            <div class="video-gen-text" id="status_text_${uid}">🎬 Video hazırlanıyor...</div>
            <div class="video-gen-hint" id="status_hint_${uid}">Bağlantı kuruluyor...</div>
        </div>
    </div>
</div>\n\n`;
                    setTimeout(() => {
                        startVideoGeneration(vidRes.params?.prompt || 'Make this image come alive', uid);
                    }, 50);
                }

                fullText = cleanAssistantToolOutput(fullText);
                suffixHTML = `<hr style="border-color:rgba(255,255,255,0.05);margin:16px 0 12px 0;">
<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
<span style="font-size:0.8rem;color:rgba(255,255,255,0.5);display:flex;align-items:center;gap:4px;"><span style="color:#10b981;">✅</span> Araçlar tamamlandı:</span>
${toolBadges}
</div>\n\n`;

                bodyEl.innerHTML = renderBodyContent(fullText) + '<span class="stream-cursor">▊</span>';
                scrollToBottom();

            } else if (ev.type === 'done') {
                state.isToolExecuting = false;
                fullText = cleanAssistantToolOutput(fullText);
                if (hasGeneratedChart && !fullText.trim()) fullText = '📊 Grafik oluşturuldu.';
                const runningStep = [...agentSteps].reverse().find(step => step.status === 'running');
                if (runningStep) {
                    runningStep.status = hasError ? 'error' : 'done';
                    runningStep.detail = hasError ? 'Ajan hata verdi' : 'Sonuç hazır';
                }
                if (!hasError && agentSteps.length && !fullText.trim() && !prefixHTML.trim()) {
                    hasError = true;
                    agentScreenHTML = renderAgentPanel(agentSteps, false);
                    bodyEl.innerHTML = renderBodyContent('❌ Ajan görevi tamamladı ancak sonuç metni döndürmedi. Space yanıtında hata olabilir; logları kontrol et ve tekrar dene.');
                } else if (!hasError && agentSteps.length) {
                    agentScreenHTML = renderAgentPanel(agentSteps, false);
                    bodyEl.innerHTML = renderBodyContent(fullText);
                }
                scrollToBottom();

            } else if (ev.type === 'error') {
                bodyEl.innerHTML = `<div style="color:#ef4444;">❌ Hata: ${ev.message || 'Bilinmeyen hata'}</div>`;
                scrollToBottom();
                hasError = true;
            }
            
            // Add copy button to code blocks
            bodyEl.querySelectorAll('pre').forEach(pre => {
                if (!pre.querySelector('.code-header')) {
                    const code = pre.querySelector('code');
                    const lang = code?.className?.match(/language-(\w+)/)?.[1] || 'code';
                    const header = document.createElement('div');
                    header.className = 'code-header';
                    header.innerHTML = `<span>${lang}</span><button class="copy-btn" onclick="copyCode(this)">📋 Kopyala</button>`;
                    pre.insertBefore(header, pre.firstChild);
                }
            });
        }, (err) => {
            bodyEl.innerHTML = `<div style="color:#ef4444; padding: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.2); border-radius: 8px; margin-top: 5px;">❌ <strong>Sistem Hatası</strong><br>${err.message || 'Bağlantı kurulamadı.'}</div>`;
            hasError = true;
            state.isLoading = false;
            state.abortController = null;
            state.isToolExecuting = false;
            DOM.stopBtn.style.display = 'none';
            DOM.sendBtn.style.display = 'flex';
        }, (successfulTarget) => {
            // Done callback
            state.isToolExecuting = false;
            if (!hasError && fullText.trim()) {
                const provider = successfulTarget ? successfulTarget.provider : "";
                registerUsage(state.selectedModel, provider);
            }
            state.isLoading = false;
            state.abortController = null;
            DOM.stopBtn.style.display = 'none';
            DOM.sendBtn.style.display = 'flex';
            
            if (!hasError && fullText.trim() === '' && !agentScreenHTML && !prefixHTML.trim()) {
                bodyEl.innerHTML = `<div style="color:#ef4444; padding: 10px; background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.2); border-radius: 8px; margin-top: 5px;">❌ <strong>Model Boş Yanıt Döndürdü</strong><br>Seçilen model (${state.selectedModel}) herhangi bir metin üretmedi. API sağlayıcısı geçici olarak yoğun olabilir veya model bu isteği işleyememiş olabilir. Lütfen tekrar deneyin veya sol alttaki menüden başka bir model seçin.</div>`;
                hasError = true;
            }

            // Frontend Fallback Tool Executor (if backend missed it)
            if (!hasError && !agentScreenHTML) {
                const toolMatchStr = extractLooseToolPayloads(fullText)[0] || null;
                if (toolMatchStr) {
                    try {
                        const parsed = parseLooseToolPayload(toolMatchStr);
                        if (parsed.tool && parsed.tool.startsWith("browser_")) {
                            const action = parsed.tool.replace("browser_", "");
                            
                            // Hide JSON from text
                            fullText = stripGaziToolPayloads(fullText);
                            
                            // Show loading UI
                            agentScreenHTML = `
                                <div class="apple-agent-screen" style="margin: 16px 0; padding: 16px; background: rgba(20,20,24,0.6); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; max-width: 400px;">
                                    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 12px; color: #e2e8f0; font-size: 0.95rem; font-weight: 500;">
                                        <span style="font-size: 1.1rem;">🌐</span>
                                        <span>Gidiliyor (Fallback): ${parsed.params?.url || 'Web Sitesi'}</span>
                                    </div>
                                    <div style="height: 200px; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.2); border-radius: 8px;">
                                        <div class="tool-spinner" style="width:24px;height:24px;border:3px solid rgba(255,255,255,0.2);border-top-color:#fff;border-radius:50%;animation:tool-spin 1s linear infinite;"></div>
                                    </div>
                                </div>
                            `;
                            bodyEl.innerHTML = renderBodyContent(fullText);
                            scrollToBottom();
                            
                            // Execute the tool
                            fetch('/api/browser', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ action: action, ...parsed.params })
                            }).then(res => res.json()).then(data => {
                                if (data.error) throw new Error(data.error);
                                const screenshot = data.screenshot || '';
                                agentScreenHTML = `
                                    <div class="apple-agent-screen" style="margin: 16px 0; padding: 16px; background: rgba(20,20,24,0.6); border: 1px solid rgba(255,255,255,0.08); border-radius: 16px; max-width: 400px;">
                                        <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 12px; color: #e2e8f0; font-size: 0.95rem; font-weight: 500;">
                                            <span style="font-size: 1.1rem;">🌐</span>
                                            <span>İşlem Tamamlandı</span>
                                        </div>
                                        ${screenshot ? `<img src="${screenshot}" style="width: 100%; display: block; border-radius: 8px;" alt="Browser" />` : ''}
                                    </div>
                                `;
                                bodyEl.innerHTML = (prefixHTML ? prefixHTML + "\\n\\n" : "") + agentScreenHTML + "\\n\\n" + renderMarkdown(formatThinkTags(fullText)) + (suffixHTML ? "\\n\\n" + suffixHTML : "");
                                scrollToBottom();
                                
                                setTimeout(() => {
                                    const sysMsg = `[SİSTEM BİLGİSİ] Araç başarıyla çalıştırıldı (Fallback). Elde edilen veriler aşağıdadır:\n\n${(data.text || '').substring(0, 4000)}\n\nLütfen bu bilgiye dayanarak görevine devam et veya kullanıcıya nihai cevabı ver.`;
                                    sendMessage(sysMsg, true, true);
                                }, 1000);
                            }).catch(err => {
                                agentScreenHTML = `<div style="color:red; margin:10px 0;">⚠️ Fallback aracı hata verdi: ${err.message}</div>`;
                                bodyEl.innerHTML = renderBodyContent(fullText);
                                
                                setTimeout(() => {
                                    const sysMsg = `[SİSTEM BİLGİSİ] Aracı (Fallback) çalıştırırken teknik bir hata oluştu:\n\n${err.message}\n\nLütfen başka bir yöntem dene veya bu durumu kullanıcıya açıkla.`;
                                    sendMessage(sysMsg, true, true);
                                }, 1000);
                            });
                            
                            return; // Halt normal done logic!
                        }
                    } catch(e) { console.error("Fallback JSON error", e); }
                }
            }

        });
        
        
        if (!hasError) {
            fullText = cleanAssistantToolOutput(fullText);
            if (!fullText.trim() && !agentScreenHTML && !prefixHTML.trim()) {
                bodyEl.innerHTML = `<div style="color:var(--text-muted);font-style:italic;">⚠️ Model yanıt vermedi veya boş cevap döndü. Güvenlik filtrelerine takılmış veya bağlantı kesilmiş olabilir. Lütfen sorunuzu farklı kelimelerle yazmayı veya başka bir model seçmeyi deneyin.</div>`;
            } else {
                bodyEl.innerHTML = (prefixHTML ? prefixHTML + "\n\n" : "") + (agentScreenHTML ? agentScreenHTML + "\n\n" : "") + renderMarkdown(formatThinkTags(fullText)) + (suffixHTML ? "\n\n" + suffixHTML : "");
            }
        }

        // Mesajı kaydet
        if (!hasError && fullText.trim() && (finalText || fullText)) {
            chat.messages.push({
                role: 'assistant',
                content: finalText || fullText,
                timestamp: ts,
                ...(agentSteps.length ? {
                    agentRun: {
                        steps: agentSteps.map(step => ({
                            tool: step.tool,
                            params: step.params || {},
                            status: step.status || 'done',
                            detail: step.detail || '',
                            screenshot: step.screenshot || ''
                        }))
                    }
                } : {})
            });
            updateContextMeter();
            
            // Uzun süreli hafızaya kaydet
            if (state.selectedModel === 'GaziGPT Extended') {
                longTermMemory.push({ user: message, ai: finalText || fullText });
                if (longTermMemory.length > 50) {
                    longTermMemory.shift();
                }
                localStorage.setItem('gazigpt_long_term_memory', JSON.stringify(longTermMemory));
            }
            
            // Action bar'ı göster ve innerHTML'ini doldur
            const actionsDiv = msgDiv.querySelector('.message-actions');
            if (actionsDiv) {
                actionsDiv.style.display = 'flex';
                actionsDiv.innerHTML = `
                    <button class="action-btn" onclick="copyMessageText(this)" title="Kopyala">
                        <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                    </button>
                    <button class="action-btn" onclick="likeMessage(this)" title="Beğen">
                        <svg viewBox="0 0 24 24"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>
                    </button>
                    <button class="action-btn" onclick="dislikeMessage(this)" title="Beğenme">
                        <svg viewBox="0 0 24 24"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"></path></svg>
                    </button>
                    <button class="action-btn" onclick="shareMessage(this)" title="Paylaş">
                        <svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
                    </button>
                    <button class="action-btn" onclick="regenerateMessage(this)" title="Yeniden Oluştur">
                        <svg viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
                    </button>
                    <button class="action-btn" onclick="playTTSMessage(this)" title="Okuma (TTS)">
                        <svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
                    </button>
                `;
            }
        }

        // Son güvenlik: cursor kaldıysa temizle
        const leftoverCursor = bodyEl.querySelector('.stream-cursor');
        if (leftoverCursor) leftoverCursor.remove();

    } catch (err) {
        hideTypingIndicator();
        if (err.name === 'AbortError') {
            // Kullanıcı durdurdu — o ana kadar gelen metni kaydet
            if (fullText || prefixHTML || suffixHTML) {
                const partialText = (prefixHTML ? prefixHTML + "\n\n" : "") + fullText + (suffixHTML ? "\n\n" + suffixHTML : "");
                chat.messages.push({ role: 'assistant', content: partialText, timestamp: ts });
                updateContextMeter();
            }
            // Cursor temizle
            const cursorEl = document.querySelector('.message-assistant:last-child .stream-cursor');
            if (cursorEl) cursorEl.remove();
            showToast('Yanıt durduruldu', 'success');
        } else {
            appendMessage('assistant', '❌ Bağlantı hatası: ' + err.message);
        }
    }

    chat.updated_at = new Date().toISOString();
    all[state.currentChatId] = chat;
    saveChatsToStorage(all);
    renderChatList();
    updateContextMeter();

    state.isLoading = false;
    state.abortController = null;
    DOM.stopBtn.style.display = 'none';
    DOM.sendBtn.style.display = 'flex';
    DOM.messageInput.focus();
}

/** Streaming yanıtı durdur */
function stopGeneration() {
    if (state.abortController) {
        state.abortController.abort();
    }
}

/** Streaming için boş assistant mesaj kutusu */
function createStreamingMessage(timestamp) {
    if (state.isContinuation) {
        const msgs = DOM.chatMessages.querySelectorAll('.message-assistant');
        if (msgs.length > 0) {
            const div = msgs[msgs.length - 1];
            // Keep the existing assistant message; continuation output is
            // appended to it instead of replacing the previous answer.
            const bodyEl = div.querySelector('.message-body');
            if (bodyEl) {
                if (!bodyEl.querySelector('.stream-cursor')) {
                    bodyEl.insertAdjacentHTML('beforeend', '<span class="stream-cursor">▊</span>');
                }
            }
            scrollToBottom();
            return div;
        }
    }

    const time = formatTime(timestamp);
    const div = document.createElement('div');
    div.className = 'message message-assistant';
    div.innerHTML = `
        <div class="message-header">
            <div class="message-avatar">${getAssistantAvatar()}</div>
            <span class="message-sender">GaziGPT</span>
            <span class="message-time">${time}</span>
        </div>
        <div class="message-body"><span class="stream-cursor">▊</span></div>
        <div class="message-actions" style="display:none;"></div>
    `;
    DOM.chatMessages.appendChild(div);
    fixAvatarBg(div);
    scrollToBottom();
    return div;
}

/** Logo varsa img (arkas\u0131 transparent), yoksa emoji d\u00f6ner */
function getAssistantAvatar() {
    if (logoSrc) return `<img src="${logoSrc}" alt="GaziGPT" onerror="this.onerror=null;this.src='${DEFAULT_LOGO_SRC}';" style="width:36px;height:36px;border-radius:8px;object-fit:cover;">`;
    return '✨';
}

/** Mesaj avatarlarında logo varsa arka planı kaldır */
function fixAvatarBg(el) {
    if (!logoSrc) return;
    const avatar = el.querySelector('.message-avatar');
    if (avatar) { avatar.style.background = 'transparent'; }
}

// ─── MESSAGE RENDERING ──────────────────────
function formatThinkTags(text) {
    if (!text) return '';
    // Normalize alternative brackets to standard <think> tags
    let normalized = text
        .replace(/[\(\[\{]\s*think(?:ing)?\s*[\)\]\}]/gi, '<think>')
        .replace(/[\(\[\{]\s*\/\s*think(?:ing)?\s*[\)\]\}]/gi, '</think>');

    if (!/<\/?think>/i.test(normalized)) return text;
    
    let thoughts = [];
    let answerText = normalized;
    
    // 1. Kapanmış tüm <think>...</think> bloklarını çıkar
    let closedPattern = /<think>([\s\S]*?)<\/think>/gi;
    let m;
    let replacements = [];
    while ((m = closedPattern.exec(normalized)) !== null) {
        thoughts.push(m[1].trim());
        replacements.push(m[0]);
    }
    for (const r of replacements) {
        answerText = answerText.replace(r, '');
    }
    
    // 2. Kapanmamış son <think>... bloğu (stream devam ediyor olabilir)
    let unclosedMatch = answerText.match(/<think>([\s\S]*)$/i);
    let isStillThinking = false;
    if (unclosedMatch) {
        thoughts.push(unclosedMatch[1].trim());
        answerText = answerText.replace(unclosedMatch[0], '');
        isStillThinking = true;
    }
    
    // Artık kalan stray etiketleri temizle
    answerText = answerText.replace(/<\/?think>/gi, '').trim();
    
    // Boş düşünceleri filtrele
    thoughts = thoughts.filter(t => t.length > 0);
    if (thoughts.length === 0) return answerText;
    
    let thoughtsText = thoughts.join('\n\n');
    let openAttr = isStillThinking ? 'open' : '';
    
    return `\n\n<details class="thinking-box" ${openAttr}><summary class="thinking-header"><span class="think-icon">🧠</span> Düşünce Süreci</summary><div class="thinking-content">\n\n${thoughtsText}\n\n</div></details>\n\n${answerText}`;
}

function appendMessage(role, content, timestamp, scroll = true, agentRun = null) {
    const isUser = role === 'user';
    const time = timestamp ? formatTime(timestamp) : formatTime(new Date().toISOString());
    let renderedContent = content;
    
    if (!isUser) {
        renderedContent = formatThinkTags(renderedContent);
    }
    
    const rendered = isUser ? escapeHtml(renderedContent) : renderMarkdown(renderedContent);
    const savedAgentSteps = !isUser && agentRun && Array.isArray(agentRun.steps) ? agentRun.steps : [];
    const agentPanel = savedAgentSteps.length ? renderAgentPanel(savedAgentSteps, false) : '';

    const div = document.createElement('div');
    div.className = `message message-${role}`;
    div.innerHTML = `
        <div class="message-header">
            <div class="message-avatar">${isUser ? '👤' : getAssistantAvatar()}</div>
            <span class="message-sender">${isUser ? 'Sen' : 'GaziGPT'}</span>
            <span class="message-time">${time}</span>
        </div>
        <div class="message-body">${agentPanel}${agentPanel ? '<br>' : ''}${rendered}</div>
    `;
    if (!isUser) {
        div.innerHTML += `
        <div class="message-actions">
            <button class="action-btn" onclick="copyMessageText(this)" title="Kopyala">
                <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
            </button>
            <button class="action-btn" onclick="likeMessage(this)" title="Beğen">
                <svg viewBox="0 0 24 24"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"></path></svg>
            </button>
            <button class="action-btn" onclick="dislikeMessage(this)" title="Beğenme">
                <svg viewBox="0 0 24 24"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17"></path></svg>
            </button>
            <button class="action-btn" onclick="shareMessage(this)" title="Paylaş">
                <svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>
            </button>
            <button class="action-btn" onclick="regenerateMessage(this)" title="Yeniden Oluştur">
                <svg viewBox="0 0 24 24"><polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path></svg>
            </button>
            <button class="action-btn" onclick="playTTSMessage(this)" title="Okuma (TTS)">
                <svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
            </button>
        </div>`;
    }
    DOM.chatMessages.appendChild(div);
    if (!isUser) fixAvatarBg(div);

    // Highlight code
    div.querySelectorAll('pre code').forEach(block => hljs.highlightElement(block));

    // Copy buttons
    div.querySelectorAll('pre').forEach(pre => {
        if (!pre.querySelector('.code-header')) {
            const code = pre.querySelector('code');
            const lang = code?.className?.match(/language-(\w+)/)?.[1] || 'code';
            const header = document.createElement('div');
            header.className = 'code-header';
            header.innerHTML = `<span>${lang}</span><button class="copy-btn" onclick="copyCode(this)">📋 Kopyala</button>`;
            pre.insertBefore(header, pre.firstChild);
        }
    });

    if (scroll) scrollToBottom();
}

// ─── TYPING INDICATOR (message style) ───────
function showTypingIndicator() {
    const el = document.createElement('div');
    el.className = 'typing-message';
    el.id = 'typingIndicator';
    el.innerHTML = `
        <div class="message-header">
            <div class="message-avatar">${getAssistantAvatar()}</div>
            <span class="message-sender">GaziGPT</span>
            <span class="message-time">düşünüyor...</span>
        </div>
        <div class="typing-dots">
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
            <div class="typing-dot"></div>
        </div>
    `;
    DOM.chatMessages.appendChild(el);
    scrollToBottom();
}
function hideTypingIndicator() {
    const el = document.getElementById('typingIndicator');
    if (el) el.remove();
}

// ─── FILE ATTACHMENT ─────────────────────────
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
const DOCUMENT_EXTENSIONS = ['.pdf', '.docx', '.xlsx', '.xls'];

function getFileExtension(filename) {
    const dot = filename.lastIndexOf('.');
    return dot === -1 ? '' : filename.slice(dot).toLowerCase();
}

async function extractDocumentText(file) {
    const extension = getFileExtension(file.name);
    const arrayBuffer = await file.arrayBuffer();

    if (extension === '.pdf') {
        if (!window.pdfjsLib) throw new Error('PDF okuyucu yüklenemedi');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const pages = [];
        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
            const page = await pdf.getPage(pageNumber);
            const content = await page.getTextContent();
            const text = content.items.map(item => item.str || '').join(' ').replace(/\s+/g, ' ').trim();
            pages.push(`[Sayfa ${pageNumber}]\n${text}`);
        }
        return pages.join('\n\n');
    }

    if (extension === '.docx') {
        if (!window.mammoth) throw new Error('Word okuyucu yüklenemedi');
        const result = await window.mammoth.extractRawText({ arrayBuffer });
        return result.value || '';
    }

    if (extension === '.xlsx' || extension === '.xls') {
        if (!window.XLSX) throw new Error('Excel okuyucu yüklenemedi');
        const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
        return workbook.SheetNames.map(sheetName => {
            const sheet = workbook.Sheets[sheetName];
            return `[Çalışma sayfası: ${sheetName}]\n${window.XLSX.utils.sheet_to_csv(sheet)}`;
        }).join('\n\n');
    }

    throw new Error(`Desteklenmeyen belge türü: ${extension || 'bilinmiyor'}`);
}

const TABULAR_EXTENSIONS = ['.csv', '.xlsx', '.xls'];

function escapeChartText(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function parseDelimitedText(text) {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    const source = String(text || '').replace(/^\uFEFF/, '');
    for (let index = 0; index < source.length; index += 1) {
        const char = source[index];
        const next = source[index + 1];
        if (char === '"' && quoted && next === '"') {
            cell += '"';
            index += 1;
        } else if (char === '"') {
            quoted = !quoted;
        } else if (!quoted && (char === ',' || char === ';' || char === '\t')) {
            row.push(cell.trim());
            cell = '';
        } else if (!quoted && (char === '\n' || char === '\r')) {
            if (char === '\r' && next === '\n') index += 1;
            row.push(cell.trim());
            if (row.some(value => value !== '')) rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += char;
        }
    }
    row.push(cell.trim());
    if (row.some(value => value !== '')) rows.push(row);
    return rows;
}

function normalizeTabularMatrix(matrix) {
    const rows = (Array.isArray(matrix) ? matrix : [])
        .map(row => Array.isArray(row) ? row.map(value => String(value ?? '').trim()) : [])
        .filter(row => row.some(value => value !== ''));
    if (rows.length < 2) return { headers: [], rows: [] };

    const width = Math.max(...rows.map(row => row.length));
    const usedNames = new Map();
    const headers = Array.from({ length: width }, (_, index) => {
        const base = rows[0][index] || `Sütun ${index + 1}`;
        const count = (usedNames.get(base) || 0) + 1;
        usedNames.set(base, count);
        return count === 1 ? base : `${base} (${count})`;
    });
    const dataRows = rows.slice(1).map(row => headers.map((_, index) => row[index] || ''));
    return { headers, rows: dataRows };
}

function parseLocaleNumber(value) {
    const original = String(value ?? '').trim();
    if (!original) return null;
    let normalized = original.replace(/\s/g, '').replace(/[%₺$€£]/g, '');
    if (!/[0-9]/.test(normalized)) return null;
    const comma = normalized.lastIndexOf(',');
    const dot = normalized.lastIndexOf('.');
    if (comma !== -1 && dot !== -1) {
        normalized = comma > dot
            ? normalized.replace(/\./g, '').replace(',', '.')
            : normalized.replace(/,/g, '');
    } else if (comma !== -1) {
        normalized = normalized.replace(',', '.');
    }
    normalized = normalized.replace(/[^0-9eE+\-.]/g, '');
    const number = Number(normalized);
    return Number.isFinite(number) ? number : null;
}

async function extractTabularData(file, extension) {
    if (extension === '.csv') {
        return normalizeTabularMatrix(parseDelimitedText(await file.text()));
    }
    if (!window.XLSX) throw new Error('Excel okuyucu yüklenemedi');
    const workbook = window.XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const matrix = window.XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
    return normalizeTabularMatrix(matrix);
}

function formatChartNumber(value) {
    return new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(value);
}

function splitChartLabel(label, maxChars = 18) {
    const clean = String(label || '').trim().replace(/\s+/g, ' ');
    if (!clean) return [''];
    const words = clean.split(' ');
    if (words.length === 1) {
        return clean.length <= maxChars ? [clean] : [clean.slice(0, maxChars - 1) + '…'];
    }
    const middle = Math.ceil(words.length / 2);
    const first = words.slice(0, middle).join(' ');
    const second = words.slice(middle).join(' ');
    if (first.length <= maxChars + 4 && second.length <= maxChars + 4) return [first, second].filter(Boolean);
    const compact = `${first} ${second}`;
    return [compact.slice(0, maxChars - 1) + '…'];
}

function extractLooseToolPayloads(text) {
    const source = String(text || '');
    const matches = [];
    const startPattern = /\{\s*"tool"\s*:/g;
    for (const startMatch of source.matchAll(startPattern)) {
        const start = startMatch.index;
        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let index = start; index < source.length; index += 1) {
            const char = source[index];
            if (inString) {
                if (escaped) escaped = false;
                else if (char === '\\') escaped = true;
                else if (char === '"') inString = false;
                continue;
            }
            if (char === '"') inString = true;
            else if (char === '{') depth += 1;
            else if (char === '}') {
                depth -= 1;
                if (depth === 0) {
                    matches.push(source.slice(start, index + 1));
                    break;
                }
            }
        }
    }
    return matches;
}

function stripGaziToolPayloads(text) {
    let cleaned = String(text || '').replace(/```(?:gazi_tool|json)?\s*[\s\S]*?```/gi, '');
    for (const payload of extractLooseToolPayloads(cleaned)) cleaned = cleaned.replace(payload, '');
    return cleaned.trim();
}

function extractLooseJsonObjects(text) {
    const source = String(text || '');
    const matches = [];
    for (let start = 0; start < source.length; start += 1) {
        if (source[start] !== '{') continue;
        let depth = 0;
        let inString = false;
        let escaped = false;
        for (let index = start; index < source.length; index += 1) {
            const char = source[index];
            if (inString) {
                if (escaped) escaped = false;
                else if (char === '\\') escaped = true;
                else if (char === '"') inString = false;
                continue;
            }
            if (char === '"') inString = true;
            else if (char === '{') depth += 1;
            else if (char === '}') {
                depth -= 1;
                if (depth === 0) {
                    matches.push(source.slice(start, index + 1));
                    start = index;
                    break;
                }
            }
        }
    }
    return matches;
}

function isGeneratedChartPayload(payload) {
    return payload && typeof payload === 'object'
        && ['bar', 'line', 'chart'].includes(String(payload.type || '').toLowerCase())
        && (Array.isArray(payload.labels) || Array.isArray(payload.datasets));
}

function stripGeneratedChartPayloads(text) {
    let cleaned = String(text || '');
    for (const payload of extractLooseJsonObjects(cleaned)) {
        try {
            if (isGeneratedChartPayload(JSON.parse(payload))) cleaned = cleaned.replace(payload, '');
        } catch (_) {
            // Ignore normal prose containing unmatched JSON-like braces.
        }
    }
    return cleaned
        .replace(/\[?\s*generate_chart\s+(?:sonucu|result)\s*\]?\s*:?/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function cleanAssistantToolOutput(text) {
    return stripGeneratedChartPayloads(stripGaziToolPayloads(text));
}

function parseLooseToolPayload(raw) {
    const cleaned = String(raw || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    return JSON.parse(cleaned);
}

function buildGroupedBarChartSvg({ title = 'Veri grafiği', labels = [], datasets = [], unit = '', source = '' }, idPrefix = 'chart') {
    const series = datasets.map((dataset, index) => ({
        label: String(dataset?.label || dataset?.name || dataset?.model || `Seri ${index + 1}`),
        values: Array.isArray(dataset?.values)
            ? dataset.values
            : Array.isArray(dataset?.data)
                ? dataset.data.map(point => point && typeof point === 'object' ? point.y ?? point.value ?? point.score ?? null : point)
                : Array.isArray(dataset?.scores)
                    ? dataset.scores
                    : []
    })).filter(dataset => dataset.values.length);
    const groups = labels.map((label, groupIndex) => ({
        label: String(label ?? `Veri ${groupIndex + 1}`),
        points: series.map((dataset, seriesIndex) => ({
            seriesIndex,
            seriesLabel: dataset.label,
            value: Number(dataset.values[groupIndex])
        })).filter(point => Number.isFinite(point.value))
    })).filter(group => group.points.length);
    if (!groups.length || !series.length) return '<div class="data-viz-empty">Grafik için en az bir sayısal değer bulunamadı.</div>';

    const compactLabels = groups.length <= 6;
    const width = 760;
    const height = compactLabels ? (series.length > 1 ? 350 : 318) : 390;
    const margin = { top: series.length > 1 ? 46 : 24, right: 16, bottom: compactLabels ? 62 : 90, left: 60 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const allValues = groups.flatMap(group => group.points.map(point => point.value));
    const rawMin = Math.min(0, ...allValues);
    const rawMax = Math.max(0, ...allValues);
    const roughStep = (rawMax - rawMin || 1) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));
    const normalizedStep = roughStep / magnitude;
    const stepFactor = normalizedStep >= 5 ? 10 : normalizedStep >= 2 ? 5 : 2;
    const tickStep = Math.max(magnitude * stepFactor, 1);
    const min = rawMin < 0 ? Math.floor(rawMin / tickStep) * tickStep : 0;
    const max = rawMax > 0 ? Math.ceil(rawMax / tickStep) * tickStep : tickStep;
    const scaleY = value => margin.top + ((max - value) / (max - min || 1)) * plotHeight;
    const zeroY = scaleY(0);
    const chartId = `${idPrefix}_${Math.random().toString(36).slice(2, 8)}`;
    const titleId = `${chartId}_title`;
    const descId = `${chartId}_desc`;
    const ticks = [];
    for (let value = min; value <= max + tickStep / 2; value += tickStep) ticks.push(value);
    const tickMarkup = ticks.map(value => {
        const y = scaleY(value);
        return `<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${width - margin.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />
            <text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--chart-muted)" font-size="11">${escapeChartText(formatChartNumber(value))}</text>`;
    }).join('');
    const colors = ['var(--chart-series-1)', 'var(--chart-series-2)', 'var(--chart-series-3)', 'var(--chart-series-4)', 'var(--chart-series-5)'];
    const legendMarkup = series.length > 1
        ? series.map((dataset, index) => `<g transform="translate(${margin.left + index * 150}, 12)"><rect width="9" height="9" rx="3" fill="${colors[index % colors.length]}"/><text x="15" y="9" fill="var(--chart-muted)" font-size="11">${escapeChartText(dataset.label.slice(0, 21))}</text></g>`).join('')
        : '';
    const slot = plotWidth / groups.length;
    const groupWidth = Math.min(slot * (series.length > 1 ? 0.78 : 0.54), slot - 8);
    const gap = series.length > 1 ? Math.min(6, groupWidth / (series.length * 4)) : 0;
    const barWidth = Math.max(6, (groupWidth - gap * (series.length - 1)) / series.length);
    const bars = groups.map((group, groupIndex) => {
        const groupStart = margin.left + groupIndex * slot + (slot - groupWidth) / 2;
        const rects = group.points.map(point => {
            const x = groupStart + point.seriesIndex * (barWidth + gap);
            const valueY = scaleY(point.value);
            const y = point.value >= 0 ? valueY : zeroY;
            const barHeight = Math.max(1, Math.abs(zeroY - valueY));
            return `<g class="data-viz-bar" data-label="${escapeChartText(group.label)}" data-series="${escapeChartText(point.seriesLabel)}" data-value="${point.value}">
                <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" rx="5" fill="${colors[point.seriesIndex % colors.length]}" opacity=".88"><title>${escapeChartText(point.seriesLabel)} · ${escapeChartText(group.label)}: ${escapeChartText(formatChartNumber(point.value))}${unit ? ` ${escapeChartText(unit)}` : ''}</title></rect>
                <text x="${(x + barWidth / 2).toFixed(1)}" y="${(point.value >= 0 ? y - 7 : y + barHeight + 16).toFixed(1)}" text-anchor="middle" fill="var(--chart-foreground)" font-size="11">${escapeChartText(formatChartNumber(point.value))}</text>
            </g>`;
        }).join('');
        const labelLines = compactLabels ? splitChartLabel(group.label) : [group.label.length > 23 ? `${group.label.slice(0, 22)}…` : group.label];
        const labelY = height - margin.bottom + 20;
        const labelMarkup = labelLines.map((line, lineIndex) => `<text x="${(groupStart + groupWidth / 2).toFixed(1)}" y="${labelY + lineIndex * 13}" text-anchor="middle" fill="var(--chart-muted)" font-size="11">${escapeChartText(line.slice(0, 19))}</text>`).join('');
        return `${rects}${labelMarkup}`;
    }).join('');

    return `<svg class="data-viz-svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${titleId} ${descId}">
        <title id="${titleId}">${escapeChartText(title)}</title>
        <desc id="${descId}">${escapeChartText(`${groups.length} veri noktası; ${series.length} seri; dikey çubuk grafik${source ? `, kaynak: ${source}` : ''}`)}</desc>
        ${legendMarkup}
        ${tickMarkup}
        <line x1="${margin.left}" y1="${zeroY.toFixed(1)}" x2="${width - margin.right}" y2="${zeroY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1.5" />
        ${bars}
    </svg>`;
}

function buildBarChartSvg(chartData = {}, idPrefix = 'chart') {
    if (Array.isArray(chartData.datasets) && chartData.datasets.length) {
        return buildGroupedBarChartSvg(chartData, idPrefix);
    }
    const { title = 'Veri grafiği', labels = [], values = [], unit = '', source = '' } = chartData;
    const pairs = labels.map((label, index) => ({ label: String(label ?? ''), value: Number(values[index]) }))
        .filter(item => Number.isFinite(item.value))
        .slice(0, 24);
    if (!pairs.length) return '<div class="data-viz-empty">Grafik için en az bir sayısal değer bulunamadı.</div>';

    const compactLabels = pairs.length <= 6;
    const width = 760;
    const height = compactLabels ? 318 : 370;
    const margin = { top: 24, right: 16, bottom: compactLabels ? 62 : 90, left: 60 };
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = height - margin.top - margin.bottom;
    const rawMin = Math.min(0, ...pairs.map(item => item.value));
    const rawMax = Math.max(0, ...pairs.map(item => item.value));
    const roughStep = (rawMax - rawMin || 1) / 4;
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));
    const normalizedStep = roughStep / magnitude;
    const stepFactor = normalizedStep >= 5 ? 10 : normalizedStep >= 2 ? 5 : 2;
    const tickStep = Math.max(magnitude * stepFactor, 1);
    const min = rawMin < 0 ? Math.floor(rawMin / tickStep) * tickStep : 0;
    const max = rawMax > 0 ? Math.ceil(rawMax / tickStep) * tickStep : tickStep;
    const scaleY = value => margin.top + ((max - value) / (max - min || 1)) * plotHeight;
    const zeroY = scaleY(0);
    const chartId = `${idPrefix}_${Math.random().toString(36).slice(2, 8)}`;
    const titleId = `${chartId}_title`;
    const descId = `${chartId}_desc`;
    const ticks = [];
    for (let value = min; value <= max + tickStep / 2; value += tickStep) ticks.push(value);
    const tickMarkup = ticks.map(value => {
        const y = scaleY(value);
        return `<line x1="${margin.left}" y1="${y.toFixed(1)}" x2="${width - margin.right}" y2="${y.toFixed(1)}" stroke="var(--chart-grid)" stroke-width="1" />
            <text x="${margin.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="var(--chart-muted)" font-size="11">${escapeChartText(formatChartNumber(value))}</text>`;
    }).join('');
    const slot = plotWidth / pairs.length;
    const barWidth = Math.max(6, slot * (pairs.length <= 4 ? 0.54 : 0.68));
    const showValues = pairs.length <= 16;
    const bars = pairs.map((pair, index) => {
        const x = margin.left + index * slot + (slot - barWidth) / 2;
        const valueY = scaleY(pair.value);
        const y = pair.value >= 0 ? valueY : zeroY;
        const barHeight = Math.max(1, Math.abs(zeroY - valueY));
        const compactLabelLines = splitChartLabel(pair.label);
        const label = pair.label.length > 23 ? `${pair.label.slice(0, 22)}…` : pair.label;
        const valueMarkup = showValues
            ? `<text x="${(x + barWidth / 2).toFixed(1)}" y="${(pair.value >= 0 ? y - 7 : y + barHeight + 16).toFixed(1)}" text-anchor="middle" fill="var(--chart-foreground)" font-size="11">${escapeChartText(formatChartNumber(pair.value))}</text>`
            : '';
        const labelLines = compactLabels ? compactLabelLines : [label];
        const labelY = height - margin.bottom + 20;
        const labelMarkup = compactLabels
            ? labelLines.map((line, lineIndex) => `<text x="${(x + barWidth / 2).toFixed(1)}" y="${labelY + lineIndex * 13}" text-anchor="middle" fill="var(--chart-muted)" font-size="11">${escapeChartText(line.slice(0, 19))}</text>`).join('')
            : `<text x="${(x + barWidth / 2).toFixed(1)}" y="${labelY + 4}" text-anchor="end" transform="rotate(-35 ${(x + barWidth / 2).toFixed(1)} ${labelY + 4})" fill="var(--chart-muted)" font-size="11">${escapeChartText(label)}</text>`;
        return `<g class="data-viz-bar" data-label="${escapeChartText(pair.label)}" data-value="${pair.value}">
            <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" rx="5" fill="var(--chart-series-1)" opacity=".88">
                <title>${escapeChartText(pair.label)}: ${escapeChartText(formatChartNumber(pair.value))}${unit ? ` ${escapeChartText(unit)}` : ''}</title>
            </rect>
            ${valueMarkup}
            ${labelMarkup}
        </g>`;
    }).join('');

    return `<svg class="data-viz-svg" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="${titleId} ${descId}">
        <title id="${titleId}">${escapeChartText(title)}</title>
        <desc id="${descId}">${escapeChartText(`${pairs.length} veri noktası; dikey çubuk grafik${source ? `, kaynak: ${source}` : ''}`)}</desc>
        ${tickMarkup}
        <line x1="${margin.left}" y1="${zeroY.toFixed(1)}" x2="${width - margin.right}" y2="${zeroY.toFixed(1)}" stroke="var(--chart-axis)" stroke-width="1.5" />
        ${bars}
    </svg>`;
}

function renderDataVisualizationTable(headers, rows, labelIndex, valueIndex) {
    const visibleRows = rows.slice(0, 24);
    return `<table class="data-viz-table"><caption class="sr-only">Grafikteki değerlerin tablo karşılığı</caption><thead><tr><th>${escapeChartText(headers[labelIndex] || 'Etiket')}</th><th>${escapeChartText(headers[valueIndex] || 'Değer')}</th></tr></thead><tbody>${visibleRows.map(row => `<tr><td>${escapeChartText(row[labelIndex] || '')}</td><td>${escapeChartText(row[valueIndex] || '')}</td></tr>`).join('')}</tbody></table>`;
}

function updateDataVisualizationChart() {
    const data = state.dataVisualization;
    if (!data || !DOM.dataVizChart) return;
    const labelIndex = Number(DOM.dataVizLabelColumn?.value || 0);
    const valueIndex = Number(DOM.dataVizValueColumn?.value || 0);
    const points = data.rows
        .map(row => ({ label: row[labelIndex] || `Veri ${data.rows.indexOf(row) + 1}`, value: parseLocaleNumber(row[valueIndex]) }))
        .filter(item => item.label !== '' && Number.isFinite(item.value));
    const title = `${data.fileName || 'Veri'} · ${data.headers[valueIndex] || 'Değer'}`;
    DOM.dataVizMeta.textContent = `${points.length}/${data.rows.length} veri noktası · Dikey çubuk grafik${data.rows.length > 24 ? ' · İlk 24 satır gösteriliyor' : ''}`;
    DOM.dataVizChart.innerHTML = buildBarChartSvg({ title, labels: points.map(item => item.label), values: points.map(item => item.value), unit: data.headers[valueIndex] || '', source: data.fileName }, 'uploaded_data');
    DOM.dataVizTable.innerHTML = renderDataVisualizationTable(data.headers, data.rows, labelIndex, valueIndex);
}

function renderDataVisualization(data, fileName) {
    if (!data?.headers?.length || !data?.rows?.length || !DOM.dataVizPanel) return false;
    state.dataVisualization = { ...data, fileName };
    const signature = data.headers.join('|');
    if (DOM.dataVizLabelColumn.dataset.signature !== signature) {
        const numericColumn = data.headers.findIndex((_, index) => data.rows.some(row => Number.isFinite(parseLocaleNumber(row[index]))));
        const labelColumn = data.headers.findIndex((_, index) => index !== numericColumn && data.rows.some(row => String(row[index] || '').trim() !== ''));
        const options = data.headers.map((header, index) => `<option value="${index}">${escapeChartText(header)}</option>`).join('');
        DOM.dataVizLabelColumn.innerHTML = options;
        DOM.dataVizValueColumn.innerHTML = options;
        DOM.dataVizLabelColumn.value = String(labelColumn >= 0 ? labelColumn : 0);
        DOM.dataVizValueColumn.value = String(numericColumn >= 0 ? numericColumn : Math.min(1, data.headers.length - 1));
        DOM.dataVizLabelColumn.dataset.signature = signature;
    }
    DOM.dataVizSource.textContent = `${fileName || 'Veri dosyası'} · ${data.headers.length} sütun · ${data.rows.length} satır`;
    DOM.dataVizPanel.hidden = false;
    updateDataVisualizationChart();
    return true;
}

function clearDataVisualization() {
    state.dataVisualization = null;
    if (DOM.dataVizPanel) DOM.dataVizPanel.hidden = true;
    if (DOM.dataVizChart) DOM.dataVizChart.innerHTML = '';
    if (DOM.dataVizTable) DOM.dataVizTable.innerHTML = '';
}

function renderGeneratedChartMarkup(result) {
    if (!result) return '';
    if (result.chartBlocked) {
        return `<div class="generated-data-chart generated-data-chart-blocked">
            <div class="generated-data-chart-header"><span>📊 Grafik oluşturulmadı</span><span>Veri doğrulaması gerekli</span></div>
            <div class="generated-data-chart-warning">${escapeChartText(result.message || 'Doğrulanmış veri kaynağı bulunamadı.')}</div>
        </div>`;
    }
    if (!Array.isArray(result.labels) || !Array.isArray(result.values)) return '';
    const title = result.title || 'Veri grafiği';
    return `<div class="generated-data-chart">
        <div class="generated-data-chart-header"><span>📊 Veri grafiği</span><span>${escapeChartText(result.source || 'Ajan verisi')}</span></div>
        <h4>${escapeChartText(title)}</h4>
        ${buildBarChartSvg(result, 'agent_data')}
        <div class="generated-data-chart-note">${escapeChartText(result.info || 'Sayısal verilerden oluşturuldu.')}</div>
    </div>`;
}

function showTextAttachmentPreview(fileName, inProject) {
    if (inProject) {
        const nameEl = document.getElementById('projectFilePreviewName');
        const previewEl = document.getElementById('projectFilePreview');
        const previewImg = document.getElementById('projectFilePreviewImage');
        if (nameEl) nameEl.textContent = `📄 ${fileName}`;
        if (previewEl) previewEl.style.display = 'flex';
        if (previewImg) previewImg.style.display = 'none';
        return;
    }
    DOM.filePreviewName.textContent = `📄 ${fileName}`;
    DOM.filePreview.style.display = 'flex';
    const previewImg = document.getElementById('filePreviewImage');
    if (previewImg) previewImg.style.display = 'none';
}

function isImageFile(filename) {
    const ext = filename.toLowerCase().substring(filename.lastIndexOf('.'));
    return IMAGE_EXTENSIONS.includes(ext);
}

async function handleFileSelect(e) {
    const file = e.target.files[0];
    if (!file) return;

    const isImage = isImageFile(file.name);
    const extension = getFileExtension(file.name);
    const isDocument = DOCUMENT_EXTENSIONS.includes(extension);
    const isTabular = TABULAR_EXTENSIONS.includes(extension);
    const inProject = !!state.currentProjectId;

    if (isDocument || isTabular) {
        if (file.size > 10_000_000) {
            showToast('Belge çok büyük (maksimum 10MB)', 'error');
            DOM.fileInput.value = '';
            return;
        }
        showTextAttachmentPreview(file.name, inProject);
        showToast('Belge okunuyor...', 'success');
        try {
            const text = extension === '.csv' ? await file.text() : await extractDocumentText(file);
            if (!text.trim()) throw new Error('Belgede okunabilir metin bulunamadı');
            state.attachedFile = { name: file.name, content: text, isImage: false, documentType: extension };
            showTextAttachmentPreview(file.name, inProject);
            showToast(`${file.name} hazır`, 'success');
            if (isTabular && !inProject) {
                const tabularData = await extractTabularData(file, extension);
                if (renderDataVisualization(tabularData, file.name)) {
                    setComposerMode('data');
                    showToast('Veri grafiğe hazır', 'success');
                } else {
                    showToast('Grafik için tablo başlığı ve sayısal sütun gerekli', 'error');
                }
            }
        } catch (error) {
            clearFileAttachment();
            if (isTabular && !inProject) clearDataVisualization();
            showToast(`${file.name} okunamadı: ${error.message}`, 'error');
        } finally {
            DOM.fileInput.value = '';
        }
        return;
    }

    if (isImage) {
        // Görsel dosya — max 10MB
        if (file.size > 10_000_000) {
            showToast('Gorsel dosya cok buyuk (maks 10MB)', 'error');
            return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
            const base64Data = ev.target.result; // data:image/...;base64,...
            state.attachedFile = { name: file.name, content: base64Data, isImage: true };
            
            if (inProject) {
                const nameEl = document.getElementById('projectFilePreviewName');
                const previewEl = document.getElementById('projectFilePreview');
                const previewImg = document.getElementById('projectFilePreviewImage');
                const previewThumb = document.getElementById('projectFilePreviewThumb');
                if (nameEl) nameEl.textContent = `🖼️ ${file.name}`;
                if (previewEl) previewEl.style.display = 'flex';
                if (previewImg && previewThumb) {
                    previewThumb.src = base64Data;
                    previewImg.style.display = 'block';
                }
            } else {
                DOM.filePreviewName.textContent = `🖼️ ${file.name}`;
                DOM.filePreview.style.display = 'flex';
                const previewImg = document.getElementById('filePreviewImage');
                const previewThumb = document.getElementById('filePreviewThumb');
                if (previewImg && previewThumb) {
                    previewThumb.src = base64Data;
                    previewImg.style.display = 'block';
                }
            }
            updateContextMeter();
        };
        reader.readAsDataURL(file);
    } else {
        // Metin dosya — max 500KB
        if (file.size > 500_000) {
            showToast('Dosya cok buyuk (maks 500KB)', 'error');
            return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
            state.attachedFile = { name: file.name, content: ev.target.result, isImage: false };
            
            if (inProject) {
                const nameEl = document.getElementById('projectFilePreviewName');
                const previewEl = document.getElementById('projectFilePreview');
                const previewImg = document.getElementById('projectFilePreviewImage');
                if (nameEl) nameEl.textContent = `📎 ${file.name}`;
                if (previewEl) previewEl.style.display = 'flex';
                if (previewImg) previewImg.style.display = 'none';
            } else {
                DOM.filePreviewName.textContent = `📎 ${file.name}`;
                DOM.filePreview.style.display = 'flex';
                const previewImg = document.getElementById('filePreviewImage');
                if (previewImg) previewImg.style.display = 'none';
            }
            updateContextMeter();
        };
        reader.readAsText(file);
    }
    DOM.fileInput.value = ''; // reset
}

function clearFileAttachment() {
    state.attachedFile = null;
    DOM.filePreview.style.display = 'none';
    DOM.filePreviewName.textContent = '';
    const previewImg = document.getElementById('filePreviewImage');
    if (previewImg) previewImg.style.display = 'none';
    
    // Clear project preview
    const projectPreviewEl = document.getElementById('projectFilePreview');
    const projectNameEl = document.getElementById('projectFilePreviewName');
    const projectPreviewImg = document.getElementById('projectFilePreviewImage');
    if (projectPreviewEl) projectPreviewEl.style.display = 'none';
    if (projectNameEl) projectNameEl.textContent = '';
    if (projectPreviewImg) projectPreviewImg.style.display = 'none';
    
    updateContextMeter();
}

// ─── DELETE MODAL ────────────────────────────
function showDeleteModal(chatId) {
    state.deleteTargetId = chatId;
    DOM.deleteModal.classList.add('show');
}
function hideDeleteModal() {
    DOM.deleteModal.classList.remove('show');
    state.deleteTargetId = null;
}
function confirmDeleteChat() {
    if (state.deleteTargetId) deleteChat(state.deleteTargetId);
    hideDeleteModal();
}

// ─── SETTINGS MODAL ─────────────────────────
function showSettingsModal() {
    const s = loadSettings();
    DOM.settingsFontSize.value = s.font_size || 14;
    DOM.fontSizeValue.textContent = s.font_size || 14;
    DOM.settingsEnterSend.checked = s.send_with_enter !== false;
    DOM.settingsVoice.value = s.voice || "en-US-AvaMultilingualNeural";
    DOM.settingsModal.classList.add('show');
}
function hideSettingsModal() { DOM.settingsModal.classList.remove('show'); }

function saveSettings() {
    const s = {
        font_size: parseInt(DOM.settingsFontSize.value),
        send_with_enter: DOM.settingsEnterSend.checked,
        voice: DOM.settingsVoice.value,
    };
    saveSettingsToStorage(s);
    applySettings();
    showToast('Ayarlar kaydedildi', 'success');
    hideSettingsModal();
}

function applySettings() {
    const s = loadSettings();
    document.documentElement.style.setProperty('--font-size-base', `${s.font_size || 14}px`);
}

// ─── HELPERS ─────────────────────────────────
function openSidebar() {
    DOM.sidebar.classList.add('open');
    DOM.sidebarOverlay.classList.add('open');
}
function closeSidebar() {
    DOM.sidebar.classList.remove('open');
    DOM.sidebarOverlay.classList.remove('open');
}

function scrollToBottom() { DOM.chatMessages.scrollTop = DOM.chatMessages.scrollHeight; }

function renderMarkdown(text) {
    if (!text) return '';
    marked.setOptions({
        breaks: true, gfm: true,
        highlight: (code, lang) => {
            if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
            return hljs.highlightAuto(code).value;
        },
    });
    return marked.parse(text);
}

function formatDate(d) {
    if (!d) return '';
    const diff = Date.now() - new Date(d).getTime();
    if (diff < 60000) return 'Az önce';
    if (diff < 3600000) return `${Math.floor(diff / 60000)} dk önce`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)} saat önce`;
    if (diff < 604800000) return `${Math.floor(diff / 86400000)} gün önce`;
    return new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}
function formatTime(d) {
    return new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}
function escapeHtml(t) {
    const d = document.createElement('div');
    d.textContent = t;
    return d.innerHTML.replace(/\n/g, '<br>');
}
function copyCode(btn) {
    const code = btn.closest('pre').querySelector('code');
    navigator.clipboard.writeText(code.textContent).then(() => {
        btn.textContent = '✅ Kopyalandı!';
        setTimeout(() => btn.textContent = '📋 Kopyala', 2000);
    });
}
function setQuickPrompt(text) {
    DOM.messageInput.value = text;
    DOM.messageInput.focus();
    updateCharCount();
    updateContextMeter();
    autoResize();
}
function estimateTokens(text) {
    if (!text) return 0;
    return Math.max(1, Math.ceil(String(text).length / 4));
}
function getContextLimit(modelName = state.selectedModel) {
    return state.contextLimits[modelName] || state.contextLimits.GaziGPT || 128000;
}
function getCurrentContextTokens() {
    let total = 0;
    const all = loadChatsFromStorage();
    const chat = state.currentChatId ? all[state.currentChatId] : null;
    if (chat && Array.isArray(chat.messages)) {
        chat.messages.forEach(m => {
            if (!m.is_system && m.content) total += estimateTokens(m.content) + 4;
        });
    }
    const draft = DOM.messageInput?.value || '';
    if (draft.trim()) total += estimateTokens(draft) + 4;
    if (state.attachedFile?.content) total += estimateTokens(state.attachedFile.content) + 4;
    return total;
}
function updateContextMeter() {
    if (!DOM.contextMeter) return;
    const used = getCurrentContextTokens();
    const limit = getContextLimit();
    const pct = Math.max(0, Math.min(100, (used / limit) * 100));
    const tooltip = `${used}/${limit} token`;
    DOM.contextMeter.style.setProperty('--context-fill', pct.toFixed(1) + '%');
    DOM.contextMeter.title = tooltip;
    DOM.contextMeter.dataset.tooltip = tooltip;
    DOM.contextMeter.setAttribute('aria-label', `Bağlam kullanımı: ${tooltip}`);
}
function updateCharCount() {
    DOM.charCount.textContent = DOM.messageInput.value.length;
    updateContextMeter();
}
function autoResize() {
    DOM.messageInput.style.height = 'auto';
    DOM.messageInput.style.height = Math.min(DOM.messageInput.scrollHeight, 200) + 'px';
}

function showToast(msg, type = 'success') {
    let c = document.querySelector('.toast-container');
    if (!c) { c = document.createElement('div'); c.className = 'toast-container'; document.body.appendChild(c); }
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<span>${type === 'success' ? '✅' : '❌'}</span><span>${msg}</span>`;
    c.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
}

// ─── ACTION BUTTON HANDLERS ──────────────────────
function copyMessageText(btn) {
    const msgDiv = btn.closest('.message').querySelector('.message-body');
    let clone = msgDiv.cloneNode(true);
    clone.querySelectorAll('.thinking-box').forEach(b => b.remove());
    const text = clone.innerText.replace(/📋 Kopyala/g, '').trim();
    navigator.clipboard.writeText(text).then(() => {
        showToast('Mesaj kopyalandı', 'success');
        btn.classList.add('active');
        setTimeout(() => btn.classList.remove('active'), 2000);
    });
}
function likeMessage(btn) {
    btn.classList.toggle('active');
    const dislikeBtn = btn.parentElement.querySelector('button[title="Beğenme"]');
    if (dislikeBtn) dislikeBtn.classList.remove('active');
    if (btn.classList.contains('active')) showToast('Mesaj beğenildi', 'success');
}
function dislikeMessage(btn) {
    btn.classList.toggle('active');
    const likeBtn = btn.parentElement.querySelector('button[title="Beğen"]');
    if (likeBtn) likeBtn.classList.remove('active');
    if (btn.classList.contains('active')) showToast('Mesaj beğenilmedi', 'success');
}
function shareMessage(btn) {
    const msgDiv = btn.closest('.message').querySelector('.message-body');
    let clone = msgDiv.cloneNode(true);
    clone.querySelectorAll('.thinking-box').forEach(b => b.remove());
    const text = clone.innerText.replace(/📋 Kopyala/g, '').trim();
    
    if (navigator.share) {
        navigator.share({
            title: 'GaziGPT Yanıtı',
            text: text
        }).catch(err => console.log('Share error:', err));
    } else {
        copyMessageText(btn);
        showToast('Paylaşma desteklenmiyor. Mesaj kopyalandı.', 'success');
    }
}
function regenerateMessage(btn) {
    if (!state.currentChatId || state.isLoading) return;
    const all = loadChatsFromStorage();
    const chat = all[state.currentChatId];
    if (!chat || chat.messages.length < 2) return;
    
    // Son asistan mesajını ve varsa hatalı/yarım mesajı kaldır
    while (chat.messages.length > 0 && chat.messages[chat.messages.length - 1].role !== 'user') {
        chat.messages.pop();
    }
    saveChatsToStorage(all);
    showChatView(chat.messages);
    
    // Son kullanıcı mesajını bul
    const lastUserMsg = chat.messages[chat.messages.length - 1];
    if (lastUserMsg) {
        // Yeniden oluşturmak için input'a alıp göndermeye gerek yok, doğrudan backend'i tetikleyebiliriz
        // ama mevcut sendMessage mantığını kullanmak daha kolay:
        DOM.messageInput.value = lastUserMsg.content;
        chat.messages.pop(); // user mesajını da çıkarıp tekrar ekleteceğiz
        saveChatsToStorage(all);
        showChatView(chat.messages);
        sendMessage();
    }
}

let isPlayingTTS = false;
let currentAudio = null;
let currentTTSBtn = null;

const ttsPlayIcon = `<svg viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>`;
const ttsStopIcon = `<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12"></rect></svg>`;

function playTTSMessage(btn) {
    if (isPlayingTTS && currentAudio) {
        currentAudio.pause();
        currentAudio = null;
        isPlayingTTS = false;
        if (currentTTSBtn) {
            currentTTSBtn.classList.remove('active');
            currentTTSBtn.innerHTML = ttsPlayIcon;
            currentTTSBtn = null;
        }
        return;
    }
    
    // Eğer başka bir mesaj okunuyorsa onu durdur ve ikonunu düzelt
    if (currentAudio) {
        currentAudio.pause();
        if (currentTTSBtn) {
            currentTTSBtn.classList.remove('active');
            currentTTSBtn.innerHTML = ttsPlayIcon;
        }
    }
    
    const msgDiv = btn.closest('.message').querySelector('.message-body');
    let clone = msgDiv.cloneNode(true);
    clone.querySelectorAll('.thinking-box').forEach(b => b.remove());
    const text = clone.innerText.replace(/📋 Kopyala/g, '').trim();
    if (!text) return;

    currentTTSBtn = btn;
    btn.classList.add('active');
    btn.innerHTML = ttsStopIcon;
    
    const s = loadSettings();
    const voice = s.voice || "en-US-AvaMultilingualNeural";
    const audioUrl = `/api/tts?text=${encodeURIComponent(text.substring(0, 5000))}&voice=${encodeURIComponent(voice)}`;
    
    currentAudio = document.getElementById('ttsAudio');
    currentAudio.src = audioUrl;
    currentAudio.play().then(() => {
        isPlayingTTS = true;
        currentAudio.onended = () => {
            isPlayingTTS = false;
            if (currentTTSBtn === btn) {
                btn.classList.remove('active');
                btn.innerHTML = ttsPlayIcon;
                currentTTSBtn = null;
            }
        };
    }).catch(err => {
        showToast('Ses oynatılamadı.', 'error');
        btn.classList.remove('active');
        btn.innerHTML = ttsPlayIcon;
        isPlayingTTS = false;
        currentTTSBtn = null;
    });
}

async function loadVoices() {
    try {
        const res = await fetch('/api/voices');
        const voices = await res.json();
        DOM.settingsVoice.innerHTML = '';
        voices.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v.ShortName;
            opt.textContent = v.FriendlyName;
            DOM.settingsVoice.appendChild(opt);
        });
        const s = loadSettings();
        if (s.voice) DOM.settingsVoice.value = s.voice;
    } catch (e) {
        DOM.settingsVoice.innerHTML = '<option value="">Sesler yüklenemedi</option>';
    }
}

// ─── EVENT LISTENERS ─────────────────────────
function setupEventListeners() {
    DOM.newChatBtn.addEventListener('click', createChat);
    DOM.sendBtn.addEventListener('click', sendMessage);
    DOM.stopBtn.addEventListener('click', stopGeneration);
    if (DOM.agentModeToggle) {
        if (state.agentMode && state.composerMode === 'normal') state.composerMode = 'agent';
        DOM.agentModeToggle.classList.toggle('active', state.agentMode);
        DOM.agentModeToggle.setAttribute('aria-pressed', String(state.agentMode));
        DOM.messageInput.placeholder = state.agentMode
            ? 'Ajanın yapmasını istediğin görevi yaz…'
            : 'Mesajınızı yazın... (Shift+Enter yeni satır)';
        DOM.agentModeToggle.addEventListener('click', () => {
            state.agentMode = !state.agentMode;
            localStorage.setItem('gazigpt_agent_mode', String(state.agentMode));
            setComposerMode(state.agentMode ? 'agent' : 'normal');
            DOM.agentModeToggle.classList.toggle('active', state.agentMode);
            DOM.agentModeToggle.setAttribute('aria-pressed', String(state.agentMode));
            DOM.agentModeToggle.title = state.agentMode ? 'Ajan modu açık' : 'Ajan modunu aç/kapat';
            DOM.messageInput.placeholder = state.agentMode
                ? 'Ajanın yapmasını istediğin görevi yaz…'
                : 'Mesajınızı yazın... (Shift+Enter yeni satır)';
        });
    }

    DOM.messageInput.addEventListener('input', () => { updateCharCount(); autoResize(); });
    DOM.messageInput.addEventListener('keydown', (e) => {
        const s = loadSettings();
        if (e.key === 'Enter' && !e.shiftKey && s.send_with_enter !== false) {
            e.preventDefault();
            sendMessage();
        }
    });

    DOM.searchChats.addEventListener('input', (e) => renderChatList(e.target.value));
    DOM.toggleSidebar.addEventListener('click', () => openSidebar());
    DOM.closeSidebar.addEventListener('click', () => closeSidebar());
    DOM.sidebarOverlay.addEventListener('click', () => closeSidebar());

    // Plus menu: file, image, agent and deep research modes
    if (DOM.plusBtn && DOM.plusDropdown) {
        DOM.plusBtn.classList.toggle('active', state.agentMode);
        updateActiveModeChip();
        DOM.plusBtn.addEventListener('click', (event) => {
            event.stopPropagation();
            const isOpen = DOM.plusDropdown.classList.toggle('show');
            DOM.plusBtn.classList.toggle('is-open', isOpen);
            DOM.plusBtn.setAttribute('aria-expanded', String(isOpen));
        });
        DOM.plusDropdown.addEventListener('click', (event) => {
            const item = event.target.closest('[data-plus-action]');
            if (!item) return;
            const action = item.dataset.plusAction;
            DOM.plusDropdown.classList.remove('show');
            DOM.plusBtn.classList.remove('is-open');
            DOM.plusBtn.setAttribute('aria-expanded', 'false');
            if (action === 'file') {
                setComposerMode('file');
                DOM.fileInput.click();
            } else if (action === 'data') {
                setComposerMode('data');
                DOM.fileInput.click();
            } else if (action === 'image') {
                setComposerMode('image');
            } else if (action === 'agent') {
                setComposerMode('agent');
            } else if (action === 'research') {
                setComposerMode('research');
                const effortSelect = document.getElementById('effortSelect');
                if (effortSelect && state.selectedModel !== 'GaziGPT') {
                    effortSelect.value = 'xhigh';
                    state.selectedEffort = 'xhigh';
                }
            }
        });
        document.addEventListener('click', (event) => {
            if (!DOM.plusDropdown.contains(event.target) && !DOM.plusBtn.contains(event.target)) {
                DOM.plusDropdown.classList.remove('show');
                DOM.plusBtn.classList.remove('is-open');
                DOM.plusBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }
    if (DOM.clearActiveMode) {
        DOM.clearActiveMode.addEventListener('click', () => {
            if (state.composerMode === 'file' || state.composerMode === 'data') clearFileAttachment();
            if (state.composerMode === 'data') clearDataVisualization();
            state.agentMode = false;
            localStorage.setItem('gazigpt_agent_mode', 'false');
            setComposerMode('normal');
        });
    }
    DOM.fileInput.addEventListener('change', handleFileSelect);
    DOM.filePreviewRemove.addEventListener('click', () => {
        clearFileAttachment();
        if (state.composerMode === 'file' || state.composerMode === 'data') setComposerMode('normal');
        clearDataVisualization();
    });
    DOM.dataVizClose?.addEventListener('click', () => {
        clearDataVisualization();
        if (state.composerMode === 'data') setComposerMode('normal');
    });
    DOM.dataVizLabelColumn?.addEventListener('change', updateDataVisualizationChart);
    DOM.dataVizValueColumn?.addEventListener('change', updateDataVisualizationChart);

    // Clipboard paste — görsel yapıştırma
    DOM.messageInput.addEventListener('paste', (e) => {
        const items = e.clipboardData?.items;
        if (!items) return;

        for (const item of items) {
            if (item.type.startsWith('image/')) {
                e.preventDefault();
                const file = item.getAsFile();
                if (!file) return;

                const reader = new FileReader();
                reader.onload = (ev) => {
                    const base64Data = ev.target.result;
                    state.attachedFile = { name: 'yapistirilan-gorsel.png', content: base64Data, isImage: true };
                    DOM.filePreviewName.textContent = '🖼️ Yapıştırılan Görsel';
                    DOM.filePreview.style.display = 'flex';
                    const previewImg = document.getElementById('filePreviewImage');
                    const previewThumb = document.getElementById('filePreviewThumb');
                    if (previewImg && previewThumb) {
                        previewThumb.src = base64Data;
                        previewImg.style.display = 'block';
                    }
                    updateContextMeter();
                    showToast('Gorsel yapistirild!', 'success');
                };
                reader.readAsDataURL(file);
                break; // sadece ilk görseli al
            }
        }
    });

    // Delete modal
    DOM.confirmDelete.addEventListener('click', confirmDeleteChat);
    DOM.cancelDelete.addEventListener('click', hideDeleteModal);
    DOM.deleteModal.addEventListener('click', (e) => { if (e.target === DOM.deleteModal) hideDeleteModal(); });

    // Settings
    DOM.settingsBtn.addEventListener('click', showSettingsModal);
    DOM.closeSettings.addEventListener('click', hideSettingsModal);
    DOM.settingsModal.addEventListener('click', (e) => { if (e.target === DOM.settingsModal) hideSettingsModal(); });
    DOM.saveSettingsBtn.addEventListener('click', saveSettings);
    DOM.settingsFontSize.addEventListener('input', (e) => { DOM.fontSizeValue.textContent = e.target.value; });
    DOM.clearAllChatsBtn.addEventListener('click', () => {
        if (confirm('Tüm sohbetler silinecek. Emin misiniz?')) clearAllChats();
    });

    // Shortcuts
    document.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.key === 'n') { e.preventDefault(); createChat(); }
        if (e.key === 'Escape') { hideDeleteModal(); hideSettingsModal(); hideCreateGaziGptModal(); closeSidebar(); }
    });

    // Projects Listeners
    if (DOM.projectsArrow) {
        DOM.projectsArrow.addEventListener('click', (e) => {
            e.stopPropagation();
            const isClosed = DOM.projectsSubmenu.style.display === 'none';
            DOM.projectsSubmenu.style.display = isClosed ? 'flex' : 'none';
            DOM.projectsArrow.classList.toggle('open', isClosed);
        });
    }
    
    const projectsBtn = $('#navProjectsBtn');
    if (projectsBtn) {
        projectsBtn.addEventListener('click', (e) => {
            if (e.target.id === 'projectsArrow' || e.target.closest('#projectsArrow')) return;
            openProjectsDashboard();
        });
    }

    const searchChatsBtn = $('#navSearchChatsBtn');
    if (searchChatsBtn) {
        searchChatsBtn.addEventListener('click', () => {
            const container = $('#sidebarSearchContainer');
            if (container) {
                const isHidden = container.style.display === 'none';
                container.style.display = isHidden ? 'block' : 'none';
                if (isHidden) $('#searchChats')?.focus();
            }
        });
    }

    if (DOM.navGaziGptsBtn) DOM.navGaziGptsBtn.addEventListener('click', showGaziGptDashboard);
    if (DOM.createGaziGptBtn) DOM.createGaziGptBtn.addEventListener('click', showCreateGaziGptModal);
    if (DOM.closeCreateGaziGpt) DOM.closeCreateGaziGpt.addEventListener('click', hideCreateGaziGptModal);
    if (DOM.cancelCreateGaziGpt) DOM.cancelCreateGaziGpt.addEventListener('click', hideCreateGaziGptModal);
    if (DOM.createGaziGptModal) DOM.createGaziGptModal.addEventListener('click', (event) => {
        if (event.target === DOM.createGaziGptModal) hideCreateGaziGptModal();
    });
    if (DOM.gaziGptTypeInput) DOM.gaziGptTypeInput.addEventListener('change', updateMultiAgentBuilder);
    if (DOM.saveGaziGptBtn) DOM.saveGaziGptBtn.addEventListener('click', saveNewGaziGpt);
    [DOM.readyGaziGptGrid, DOM.customGaziGptGrid].forEach(grid => {
        grid?.addEventListener('click', (event) => {
            if (event.target.closest('[data-create-gazi-gpt]')) {
                showCreateGaziGptModal();
                return;
            }
            const menuButton = event.target.closest('.gazi-gpt-card-menu');
            const card = event.target.closest('[data-gazi-gpt-id]');
            if (menuButton && card) {
                event.stopPropagation();
                const menu = card.querySelector('.gazi-gpt-card-menu-dropdown');
                const isOpen = menu?.classList.toggle('show');
                menuButton.setAttribute('aria-expanded', String(Boolean(isOpen)));
                grid.querySelectorAll('.gazi-gpt-card-menu-dropdown.show').forEach(otherMenu => {
                    if (otherMenu !== menu) otherMenu.classList.remove('show');
                });
                return;
            }
            const actionButton = event.target.closest('[data-gazi-action]');
            if (actionButton && card) {
                event.stopPropagation();
                const profile = findGaziGptProfile(card.dataset.gaziGptId);
                if (actionButton.dataset.gaziAction === 'rename') showCreateGaziGptModal(profile);
                if (actionButton.dataset.gaziAction === 'delete') deleteCustomGaziGPT(profile);
                return;
            }
            if (card) selectGaziGPT(findGaziGptProfile(card.dataset.gaziGptId));
        });
    });
    document.addEventListener('click', (event) => {
        if (!event.target.closest('.gazi-gpt-card-menu')) {
            document.querySelectorAll('.gazi-gpt-card-menu-dropdown.show').forEach(menu => menu.classList.remove('show'));
        }
    });

    if (DOM.newProjectDashBtn) DOM.newProjectDashBtn.addEventListener('click', showCreateProjectModal);
    if (DOM.searchProjectsInput) DOM.searchProjectsInput.addEventListener('input', (e) => {
        state.projectSearchQuery = e.target.value;
        renderProjectsDashboard();
    });

    const filterTabs = $$('.filter-tab');
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            state.projectFilter = tab.dataset.filter;
            renderProjectsDashboard();
        });
    });

    if (DOM.closeCreateProject) DOM.closeCreateProject.addEventListener('click', hideCreateProjectModal);
    if (DOM.createProjectModal) DOM.createProjectModal.addEventListener('click', (e) => {
        if (e.target === DOM.createProjectModal) hideCreateProjectModal();
    });
    if (DOM.confirmCreateProjectBtn) DOM.confirmCreateProjectBtn.addEventListener('click', () => {
        const name = DOM.newProjectNameInput.value.trim();
        if (name) {
            createProject(name);
            hideCreateProjectModal();
        } else {
            showToast('Lütfen proje ismi girin', 'error');
        }
    });

    if (DOM.closeWorkspaceBtn) DOM.closeWorkspaceBtn.addEventListener('click', closeProjectWorkspace);
    if (DOM.tabCodeBtn) DOM.tabCodeBtn.addEventListener('click', () => switchProjectTab('code'));
    if (DOM.tabPreviewBtn) DOM.tabPreviewBtn.addEventListener('click', () => switchProjectTab('preview'));

    if (DOM.projectSendBtn) DOM.projectSendBtn.addEventListener('click', sendProjectMessage);
    if (DOM.projectMessageInput) {
        DOM.projectMessageInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendProjectMessage();
            }
        });
    }

    const projectAttachBtn = document.getElementById('projectAttachBtn');
    if (projectAttachBtn) {
        projectAttachBtn.addEventListener('click', () => DOM.fileInput.click());
    }

    const projectFilePreviewRemove = document.getElementById('projectFilePreviewRemove');
    if (projectFilePreviewRemove) {
        projectFilePreviewRemove.addEventListener('click', () => {
            clearFileAttachment();
            if (state.composerMode === 'file' || state.composerMode === 'data') setComposerMode('normal');
            clearDataVisualization();
        });
    }
}

// ─── MODEL SELECTOR ───────────────────────────
function setupModelSelector() {
    const btn = document.getElementById('modelSelectorBtn');
    const dropdown = document.getElementById('modelDropdown');
    const options = document.querySelectorAll('.model-option');
    const currentName = document.getElementById('currentModelName');

    if(!btn || !dropdown) return;

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        dropdown.classList.toggle('show');
    });

    document.addEventListener('click', (e) => {
        if (!dropdown.contains(e.target) && !btn.contains(e.target)) {
            dropdown.classList.remove('show');
        }
    });

    options.forEach(opt => {
        opt.addEventListener('click', () => {
            options.forEach(o => {
                o.classList.remove('active');
                o.querySelector('.model-check').innerHTML = '';
            });
            opt.classList.add('active');
            opt.querySelector('.model-check').innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg>';
            
            const modelName = opt.dataset.model;
            currentName.textContent = modelName;
            state.selectedModel = modelName;
            state.activeGaziGPT = null;
            state.composerMode = 'normal';
            state.deepResearch = false;
            state.agentMode = false;
            localStorage.setItem('gazigpt_agent_mode', 'false');
            DOM.plusBtn?.classList.remove('active');
            updateActiveModeChip();
            if (DOM.agentModeToggle) {
                DOM.agentModeToggle.classList.remove('active');
                DOM.agentModeToggle.setAttribute('aria-pressed', 'false');
            }
            dropdown.classList.remove('show');
            updateContextMeter();

            const effortSelect = document.getElementById('effortSelect');
            if (effortSelect) {
                if (modelName === 'GaziGPT') {
                    effortSelect.value = 'no';
                    state.selectedEffort = 'no';
                    Array.from(effortSelect.options).forEach(opt => {
                        if (opt.value !== 'no') {
                            opt.disabled = true;
                            opt.title = 'GaziGPT için diğer seçenekler kapalıdır.';
                        }
                    });
                    effortSelect.title = 'GaziGPT için diğer seçenekler kapalıdır.';
                } else {
                    Array.from(effortSelect.options).forEach(opt => {
                        opt.disabled = false;
                        opt.title = '';
                    });
                    effortSelect.title = '';
                    if (state.selectedEffort === 'no') {
                        effortSelect.value = 'low';
                        state.selectedEffort = 'low';
                    }
                }
            }
            
            showToast(modelName + ' seçildi', 'success');
        });
    });

    const effortSelect = document.getElementById('effortSelect');
    if (effortSelect) {
        effortSelect.addEventListener('change', (e) => {
            state.selectedEffort = e.target.value;
        });
    }
}
document.addEventListener('DOMContentLoaded', setupModelSelector);

// ─── IMAGE LIGHTBOX (Tam Ekran Modal) ────────
function openImageLightbox(src) {
    let overlay = document.getElementById('imageLightboxOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'imageLightboxOverlay';
        overlay.style.cssText = `
            position:fixed; top:0; left:0; width:100vw; height:100vh;
            background:rgba(0,0,0,0.92); z-index:99999;
            display:flex; align-items:center; justify-content:center;
            cursor:zoom-out; opacity:0; transition:opacity 0.25s ease;
            backdrop-filter:blur(8px);
        `;
        overlay.innerHTML = `
            <button id="lightboxClose" style="
                position:absolute; top:20px; right:24px;
                background:rgba(255,255,255,0.12); border:none;
                color:#fff; font-size:28px; width:44px; height:44px;
                border-radius:50%; cursor:pointer; display:flex;
                align-items:center; justify-content:center;
                backdrop-filter:blur(4px); transition:background 0.2s;
            " onmouseover="this.style.background='rgba(255,255,255,0.25)'"
               onmouseout="this.style.background='rgba(255,255,255,0.12)'"
            >✕</button>
            <img id="lightboxImg" style="
                max-width:92vw; max-height:90vh;
                border-radius:12px; object-fit:contain;
                box-shadow:0 20px 60px rgba(0,0,0,0.6);
                transition:transform 0.3s ease;
            " alt="Görsel">
            <div style="
                position:absolute; bottom:24px; display:flex; gap:12px;
            ">
                <button onclick="downloadImage(document.getElementById('lightboxImg').src, 'gorsel.png')" style="
                    background:rgba(255,255,255,0.12); border:1px solid rgba(255,255,255,0.15);
                    color:#fff; padding:10px 20px; border-radius:10px;
                    cursor:pointer; font-size:14px; backdrop-filter:blur(4px);
                    transition:background 0.2s;
                " onmouseover="this.style.background='rgba(255,255,255,0.25)'"
                   onmouseout="this.style.background='rgba(255,255,255,0.12)'"
                >💾 İndir</button>
            </div>
        `;
        document.body.appendChild(overlay);
        
        // Kapatma eventleri
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay || e.target.id === 'lightboxClose') {
                closeLightbox();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && overlay.style.display === 'flex') {
                closeLightbox();
            }
        });
    }
    
    const img = document.getElementById('lightboxImg');
    img.src = src;
    overlay.style.display = 'flex';
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
}

function closeLightbox() {
    const overlay = document.getElementById('imageLightboxOverlay');
    if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(() => { overlay.style.display = 'none'; }, 250);
    }
}

// ─── IMAGE DOWNLOAD (URL gizli) ─────────────
async function downloadImage(src, filename) {
    try {
        const response = await fetch(src);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename || 'gorsel.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('Görsel indiriliyor...', 'success');
    } catch (err) {
        // Fallback: doğrudan aç
        window.open(src, '_blank');
    }
}

// ─── VIDEO GENERATION HELPERS ────────────────
async function startVideoGeneration(prompt, uid) {
    const statusText = document.getElementById('status_text_' + uid);
    const statusHint = document.getElementById('status_hint_' + uid);
    const container = document.getElementById('container_' + uid);

    try {
        // 1. Find the input image to animate
        let imageSrc = null;
        if (state.attachedFile && state.attachedFile.isImage) {
            imageSrc = state.attachedFile.content;
        } else {
            // Fallback: search DOM for the last generated image
            const lastImg = document.querySelector('.generated-image-container img');
            if (lastImg) {
                imageSrc = lastImg.src;
            }
        }

        if (!imageSrc) {
            if (statusText) statusText.textContent = '🎨 Başlangıç görseli oluşturuluyor...';
            if (statusHint) statusHint.textContent = 'Önce yapay zeka ile görsel çiziliyor...';
            const seed = Math.floor(Math.random() * 999999999) + 1;
            imageSrc = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?model=flux&nologo=true&seed=${seed}&width=1024&height=1024`;
        }

        const spaces = [
            { id: 'lightricks-ltx-2-3', type: 'ltx' },
            { id: 'lightricks-ltx-video-fast', type: 'ltx' }
        ];

        let spaceIndex = 0;

        async function runGeneration() {
            if (spaceIndex >= spaces.length) {
                // FALLBACK: Perform browser-side canvas animation and compile to MP4/WebM using MediaRecorder
                if (statusText) statusText.textContent = '🎬 Sinematik video oluşturuluyor...';
                if (statusHint) statusHint.textContent = 'Tarayıcı tabanlı 3D Parallax render motoru devreye giriyor (ücretsiz)...';
                
                await generateClientSideVideo(imageSrc, container);
                return;
            }
            const currentSpace = spaces[spaceIndex];

            if (statusText) statusText.textContent = `📤 Görsel yükleniyor... (${spaceIndex + 1}/${spaces.length})`;
            if (statusHint) statusHint.textContent = `${currentSpace.id} sunucusuna görsel gönderiliyor...`;

            // 2. Upload to proxy
            const proxyRes = await fetch('/api/upload-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    image_data: imageSrc,
                    space: currentSpace.id,
                    filename: 'input_image.png'
                })
            });

            if (!proxyRes.ok) {
                console.warn(`Proxy upload failed for space ${currentSpace.id}, trying next space...`);
                spaceIndex++;
                return runGeneration();
            }

            const uploadData = await proxyRes.json();
            if (!uploadData || !uploadData[0]) {
                console.warn(`No server path returned for space ${currentSpace.id}, trying next space...`);
                spaceIndex++;
                return runGeneration();
            }
            const serverPath = uploadData[0];

            if (statusText) statusText.textContent = '⏳ Kuyruğa katılıyor...';
            if (statusHint) statusHint.textContent = `${currentSpace.id} video sırasına giriliyor...`;

            const sessionHash = Math.random().toString(36).substring(2, 13);
            const joinRes = await fetch(`https://${currentSpace.id}.hf.space/gradio_api/queue/join`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    data: [
                        { path: serverPath, orig_name: 'input_image.png', meta: { _type: "gradio.FileData" } },
                        prompt,
                        3.0,   // duration
                        false, // enhance prompt
                        10,    // seed
                        true,  // randomize seed
                        1024,  // height
                        1536   // width
                    ],
                    event_data: null,
                    fn_index: 2,
                    session_hash: sessionHash
                })
            });

            if (!joinRes.ok) {
                console.warn(`Queue join failed for space ${currentSpace.id}, trying next space...`);
                spaceIndex++;
                return runGeneration();
            }

            // Start listening to the SSE queue
            const eventSourceUrl = `https://${currentSpace.id}.hf.space/gradio_api/queue/data?session_hash=${sessionHash}`;
            const es = new EventSource(eventSourceUrl);

            const handleEvent = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.msg === 'estimation') {
                        const queuePosition = data.rank !== undefined ? data.rank : '?';
                        const eta = data.queue_eta ? Math.round(data.queue_eta) + ' sn' : 'bilinmiyor';
                        if (statusText) statusText.textContent = '⏳ Sırada bekleniyor...';
                        if (statusHint) statusHint.textContent = `Sıranız: ${queuePosition} | Sunucu: ${currentSpace.id} | Süre: ${eta}`;
                    } else if (data.msg === 'process_starts') {
                        if (statusText) statusText.textContent = '🎬 Video üretiliyor...';
                        if (statusHint) statusHint.textContent = 'Yapay zeka kareleri çiziyor (3-10 saniye)...';
                    } else if (data.msg === 'process_completed') {
                        es.close();
                        if (data.success && data.output && data.output.data && data.output.data[0]) {
                            const videoData = data.output.data[0];
                            const videoUrl = videoData.video ? videoData.video.path : (videoData.path || videoData);
                            const fullVideoUrl = videoUrl.startsWith('http') ? videoUrl : `https://${currentSpace.id}.hf.space/file=${videoUrl}`;
                            
                            renderFinishedVideo(container, fullVideoUrl);
                        } else {
                            throw new Error(data.output?.error || 'Video üretimi tamamlanamadı.');
                        }
                    } else if (data.msg === 'process_failed' || data.msg === 'queue_full') {
                        es.close();
                        throw new Error(data.message || 'HuggingFace kuyruk hatası veya kota sınırı.');
                    }
                } catch (err) {
                    es.close();
                    console.warn(`Space ${currentSpace.id} execution failed:`, err.message, `, trying next space...`);
                    spaceIndex++;
                    runGeneration().catch(fallbackErr => {
                        console.error('Fallback error:', fallbackErr);
                    });
                }
            };

            const gradioEvents = ['estimation', 'process_starts', 'process_completed', 'process_failed', 'queue_full', 'message'];
            gradioEvents.forEach(evt => {
                es.addEventListener(evt, handleEvent);
            });

            es.onerror = (err) => {
                es.close();
                console.warn(`EventSource connection failed for space ${currentSpace.id}, trying next space...`);
                spaceIndex++;
                runGeneration().catch(fallbackErr => {
                    console.error('Fallback error:', fallbackErr);
                });
            };
        }

        await runGeneration();

    } catch (err) {
        console.error(err);
        if (statusText) statusText.textContent = '🎬 Sinematik video oluşturuluyor...';
        if (statusHint) statusHint.textContent = 'Tarayıcı tabanlı 3D Parallax render motoru devreye giriyor (ücretsiz)...';
        await generateClientSideVideo(imageSrc, container);
    }
}

// Global store for the last generated video blob so download works reliably
let _lastVideoBlob = null;

async function generateClientSideVideo(imageSrc, container) {
    return new Promise(async (resolve) => {
        // First, convert the image to a local data URL to avoid CORS tainting
        let safeImageSrc = imageSrc;
        try {
            safeImageSrc = await loadImageAsDataURL(imageSrc);
        } catch (e) {
            console.warn('Could not convert image to data URL, using original:', e);
        }

        const img = new Image();
        // Don't set crossOrigin when src is already a data URL
        if (!safeImageSrc.startsWith('data:')) {
            img.crossOrigin = 'anonymous';
        }
        img.src = safeImageSrc;
        img.onload = () => {
            // Create target canvas
            const canvas = document.createElement('canvas');
            canvas.width = 720;
            canvas.height = 720;
            const ctx = canvas.getContext('2d');

            // Draw initial frame immediately so the recorder starts with a valid frame
            drawImageCover(ctx, img, canvas.width, canvas.height);

            // Set up recording using MediaRecorder
            let stream;
            try {
                stream = canvas.captureStream(30); // 30 fps
            } catch (e) {
                stream = null;
            }

            const chunks = [];
            let recorder = null;
            if (stream) {
                const mimeTypes = [
                    'video/webm;codecs=vp9',
                    'video/webm;codecs=vp8',
                    'video/webm',
                    'video/mp4'
                ];
                for (const mime of mimeTypes) {
                    try {
                        if (MediaRecorder.isTypeSupported(mime)) {
                            recorder = new MediaRecorder(stream, { mimeType: mime });
                            break;
                        }
                    } catch (e) { /* try next */ }
                }
            }

            if (recorder) {
                recorder.ondataavailable = (e) => {
                    if (e.data && e.data.size > 0) chunks.push(e.data);
                };
                recorder.onstop = () => {
                    const mimeType = recorder.mimeType || 'video/webm';
                    const blob = new Blob(chunks, { type: mimeType });
                    _lastVideoBlob = blob;
                    const videoUrl = URL.createObjectURL(blob);
                    const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
                    renderFinishedVideo(container, videoUrl, ext);
                    resolve();
                };
                // Use timeslice to get data chunks every 200ms for a more complete file
                recorder.start(200);
            }

            // Animation variables (sinematik pan-zoom & parallax & light sway)
            const duration = 4000; // 4 seconds video
            const startTime = performance.now();

            function drawFrame(now) {
                const elapsed = now - startTime;
                const progress = Math.min(elapsed / duration, 1);

                if (progress >= 1) {
                    // Draw the final frame
                    renderAnimationFrame(ctx, img, canvas, 1.0);
                    if (recorder && recorder.state === 'recording') {
                        // Small delay to ensure the last frame is captured
                        setTimeout(() => recorder.stop(), 100);
                    } else {
                        // No recording support fallback
                        canvas.toBlob((blob) => {
                            if (blob) {
                                _lastVideoBlob = blob;
                                const url = URL.createObjectURL(blob);
                                renderFinishedVideo(container, url, 'webp');
                            }
                            resolve();
                        }, 'image/webp');
                    }
                    return;
                }

                renderAnimationFrame(ctx, img, canvas, progress);
                requestAnimationFrame(drawFrame);
            }

            requestAnimationFrame(drawFrame);
        };
        img.onerror = () => {
            // Simple canvas error fallback
            const canvas = document.createElement('canvas');
            canvas.width = 500;
            canvas.height = 500;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#1e1e2e';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#ef4444';
            ctx.font = '20px sans-serif';
            ctx.fillText('Gorsel yuklenemedi', 150, 250);
            renderFinishedVideo(container, canvas.toDataURL(), 'png');
            resolve();
        };
    });
}

// Convert any image URL to a data URL to bypass CORS when drawing on canvas
async function loadImageAsDataURL(src) {
    // If it's already a data URL, return as-is
    if (src.startsWith('data:')) return src;
    
    // Try 1: Direct fetch with CORS
    try {
        const response = await fetch(src, { mode: 'cors' });
        if (response.ok) {
            const blob = await response.blob();
            if (blob.size > 0) {
                return await blobToDataURL(blob);
            }
        }
    } catch (e) {
        console.warn('Direct CORS fetch failed, trying server proxy...', e.message);
    }

    // Try 2: Use our server-side image proxy to bypass CORS
    try {
        const proxyUrl = '/api/image-proxy?url=' + encodeURIComponent(src);
        const proxyRes = await fetch(proxyUrl);
        if (proxyRes.ok) {
            const blob = await proxyRes.blob();
            if (blob.size > 0) {
                return await blobToDataURL(blob);
            }
        }
    } catch (e) {
        console.warn('Server proxy also failed:', e.message);
    }

    // Try 3: Load image via hidden img tag (no crossOrigin) and draw to canvas
    // This works for images that load in <img> but not via fetch
    try {
        return await loadImageViaImgTag(src);
    } catch (e) {
        console.warn('Img tag fallback also failed:', e.message);
    }

    throw new Error('All image loading methods failed for: ' + src);
}

function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

// Fallback: load image without CORS via <img> tag, draw to canvas to get data URL
// Note: This creates a tainted canvas but we extract the data URL before that matters
function loadImageViaImgTag(src) {
    return new Promise((resolve, reject) => {
        const tempImg = new Image();
        // Do NOT set crossOrigin - allows loading cross-origin images that don't support CORS
        tempImg.onload = () => {
            try {
                const c = document.createElement('canvas');
                c.width = tempImg.naturalWidth || tempImg.width;
                c.height = tempImg.naturalHeight || tempImg.height;
                const ctx2 = c.getContext('2d');
                ctx2.drawImage(tempImg, 0, 0);
                // This will throw if canvas is tainted
                const dataUrl = c.toDataURL('image/png');
                resolve(dataUrl);
            } catch (e) {
                reject(e);
            }
        };
        tempImg.onerror = () => reject(new Error('Image tag failed to load'));
        tempImg.src = src + (src.includes('?') ? '&' : '?') + '_t=' + Date.now();
    });
}

// Draw image covering the canvas (like CSS object-fit: cover)
function drawImageCover(ctx, img, cw, ch) {
    const iw = img.width;
    const ih = img.height;
    const scaleRatio = Math.max(cw / iw, ch / ih);
    const dw = iw * scaleRatio;
    const dh = ih * scaleRatio;
    ctx.drawImage(img, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
}

// Render a single animation frame with Ken Burns effect
function renderAnimationFrame(ctx, img, canvas, progress) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Ken Burns: zoom 1.0 → 1.15, pan with sine wave
    const scale = 1.0 + progress * 0.15;
    const panX = Math.sin(progress * Math.PI) * 20;
    const panY = Math.cos(progress * Math.PI) * 10;

    ctx.save();
    ctx.translate(canvas.width / 2 + panX, canvas.height / 2 + panY);
    ctx.scale(scale, scale);

    const iw = img.width;
    const ih = img.height;
    const scaleRatio = Math.max(canvas.width / iw, canvas.height / ih);
    const dw = iw * scaleRatio;
    const dh = ih * scaleRatio;
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    // Cinematic ambient light flare
    const flareX = canvas.width * 0.2 + progress * 80;
    const flareY = canvas.height * 0.2 + progress * 40;
    const grad = ctx.createRadialGradient(flareX, flareY, 5, flareX, flareY, canvas.width * 0.5);
    grad.addColorStop(0, 'rgba(255, 235, 200, 0.15)');
    grad.addColorStop(0.5, 'rgba(255, 210, 180, 0.04)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function dataURLtoBlob(dataurl) {
    const arr = dataurl.split(','), mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
}

function renderFinishedVideo(container, videoUrl, ext) {
    ext = ext || 'webm';
    container.innerHTML = `
        <div class="video-header">Videonuz hazır!</div>
        <div class="video-wrapper" style="cursor:pointer; position:relative;">
            <video id="vid_player" src="${videoUrl}" loop playsinline muted style="width:100%; border-radius:12px; display:block;"></video>
            <button class="video-play-btn" onclick="event.stopPropagation(); togglePlay(this)">
                <svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
            </button>
            <button class="video-download-btn" onclick="event.stopPropagation(); downloadVideoBlob('${ext}');" title="Videoyu İndir" style="
                position: absolute;
                top: 15px;
                right: 15px;
                background: rgba(0, 0, 0, 0.6);
                border: 1px solid rgba(255, 255, 255, 0.2);
                color: #fff;
                width: 38px;
                height: 38px;
                border-radius: 50%;
                display: flex;
                align-items: center;
                justify-content: center;
                cursor: pointer;
                z-index: 10;
                text-decoration: none;
                transition: background 0.2s, transform 0.1s;
            " onmouseover="this.style.background='rgba(0, 0, 0, 0.8)'; this.style.transform='scale(1.05)';" onmouseout="this.style.background='rgba(0, 0, 0, 0.6)'; this.style.transform='scale(1)';">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <div class="video-sparkle">✨</div>
        </div>
    `;
    // Auto-play the video when it's ready
    const vid = container.querySelector('video');
    if (vid) {
        vid.addEventListener('loadeddata', () => {
            vid.play().catch(() => {});
            const btn = container.querySelector('.video-play-btn');
            if (btn) {
                btn.classList.add('playing');
                btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
            }
        });
    }
}

function toggleVideoPlayback(wrapper) {
    const btn = wrapper.querySelector('.video-play-btn');
    if (btn) togglePlay(btn);
}

function togglePlay(btn) {
    const wrapper = btn.closest('.video-wrapper');
    const video = wrapper.querySelector('video');
    if (!video) return;
    
    if (video.paused) {
        video.muted = false;
        video.play().catch(() => {});
        btn.classList.add('playing');
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;
    } else {
        video.pause();
        btn.classList.remove('playing');
        btn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
    }
}

// Programmatic video download using the stored blob
function downloadVideoBlob(ext) {
    ext = ext || 'webm';
    if (_lastVideoBlob && _lastVideoBlob.size > 1000) {
        const url = URL.createObjectURL(_lastVideoBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'gazi_video.' + ext;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast('Video indiriliyor...', 'success');
    } else {
        // Fallback: try to get the blob from the video element's src
        const vid = document.getElementById('vid_player');
        if (vid && vid.src) {
            fetch(vid.src)
                .then(r => r.blob())
                .then(blob => {
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'gazi_video.' + ext;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    setTimeout(() => URL.revokeObjectURL(url), 5000);
                    showToast('Video indiriliyor...', 'success');
                })
                .catch(() => {
                    showToast('Video indirilemedi.', 'error');
                });
        } else {
            showToast('Video henüz hazır değil.', 'error');
        }
    }
}

// ─── PROJECTS MANAGEMENT ──────────────────────

function renderProjectsSubmenu() {
    if (!DOM.projectsSubmenu) return;
    const list = Object.values(state.projects);
    list.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    
    if (list.length === 0) {
        DOM.projectsSubmenu.innerHTML = `<div style="padding: 4px 12px; font-size: 0.8rem; color: var(--text-muted); font-style: italic;">Henüz proje yok</div>`;
        return;
    }

    DOM.projectsSubmenu.innerHTML = list.map(p => `
        <div class="submenu-item ${p.id === state.currentProjectId ? 'active' : ''}" data-id="${p.id}" onclick="openProjectWorkspace('${p.id}')">
            <span style="font-size: 0.9rem;">📁</span>
            <span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1;">${escapeHtml(p.name)}</span>
        </div>
    `).join('');
}

function openProjectsDashboard() {
    // Hide regular chat views
    DOM.emptyState.style.display = 'none';
    DOM.chatMessages.style.display = 'none';
    $('#inputArea').style.display = 'none';
    DOM.projectWorkspace.style.display = 'none';
    if (DOM.gaziGptDashboard) DOM.gaziGptDashboard.style.display = 'none';

    // Show dashboard
    DOM.projectsDashboard.style.display = 'flex';
    state.currentChatId = null;
    state.currentProjectId = null;
    
    renderProjectsDashboard();
    renderProjectsSubmenu();
    closeSidebar();
}

function renderProjectsDashboard() {
    if (!DOM.projectsDashContent) return;
    
    let list = Object.values(state.projects);
    
    // Filter
    if (state.projectFilter === 'mine') {
        // Simple mock for "mine" vs "shared"
        list = list.filter((_, idx) => idx % 2 === 0);
    } else if (state.projectFilter === 'shared') {
        list = list.filter((_, idx) => idx % 2 !== 0);
    }

    // Search
    if (state.projectSearchQuery) {
        const query = state.projectSearchQuery.toLowerCase();
        list = list.filter(p => p.name.toLowerCase().includes(query));
    }

    list.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

    if (list.length === 0) {
        DOM.projectsDashContent.innerHTML = `
            <div style="display:flex; flex-direction:column; align-items:center; gap:16px; margin:auto; text-align:center;">
                <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.06); width:72px; height:72px; border-radius:18px; display:flex; align-items:center; justify-content:center; font-size:2rem; margin-bottom:8px;">📁</div>
                <h3 style="margin:0; font-size:1.1rem; color:var(--text-primary);">Henüz proje yok</h3>
                <p style="margin:0; font-size:0.85rem; color:var(--text-muted); max-width:280px; line-height:1.4;">Yeni bir web sitesi veya kod projesi oluşturarak başlayın.</p>
                <button class="new-project-btn" onclick="showCreateProjectModal()" style="margin-top:8px;">Yeni</button>
            </div>
        `;
        return;
    }

    DOM.projectsDashContent.innerHTML = `
        <div class="projects-grid">
            ${list.map(p => `
                <div class="project-card" onclick="openProjectWorkspace('${p.id}')">
                    <div class="project-card-header">
                        <span class="project-card-icon">📁</span>
                        <button class="project-card-delete" onclick="event.stopPropagation(); deleteProject('${p.id}')" title="Projeyi Sil">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                    </div>
                    <h4 class="project-card-name">${escapeHtml(p.name)}</h4>
                    <span class="project-card-files">${Object.keys(p.files || {}).length} dosya</span>
                    <span class="project-card-date">${formatDate(p.updated_at)}</span>
                </div>
            `).join('')}
        </div>
    `;
}

function showCreateProjectModal() {
    if (DOM.createProjectModal) {
        DOM.createProjectModal.classList.add('show');
        DOM.createProjectModal.style.display = 'flex';
        DOM.newProjectNameInput.value = '';
        DOM.newProjectNameInput.focus();
    }
}

function hideCreateProjectModal() {
    if (DOM.createProjectModal) {
        DOM.createProjectModal.classList.remove('show');
        DOM.createProjectModal.style.display = 'none';
    }
}

function createProject(name) {
    const id = 'p_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    
    // Default workspace files template
    const defaultFiles = {
        'index.html': `<!DOCTYPE html>
<html lang="tr">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${name}</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <div class="welcome-container">
        <h1>Welcome to ${name}!</h1>
        <p>GaziGPT ile oluşturulan yeni projeniz başarıyla hazırlandı.</p>
        <button id="counterBtn">Tıkla: 0</button>
    </div>
    <script src="app.js"></script>
</body>
</html>`,
        'style.css': `body {
    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
    background: #0f0f15;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100vh;
    margin: 0;
}
.welcome-container {
    text-align: center;
    background: rgba(255, 255, 255, 0.03);
    border: 1px solid rgba(255, 255, 255, 0.08);
    padding: 40px;
    border-radius: 16px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.5);
}
h1 {
    color: #a78bfa;
    margin-bottom: 8px;
}
p {
    color: #9b99b0;
    margin-bottom: 24px;
}
button {
    background: linear-gradient(135deg, #7c3aed 0%, #6366f1 100%);
    border: none;
    color: white;
    padding: 10px 24px;
    border-radius: 8px;
    font-weight: 600;
    cursor: pointer;
    transition: transform 0.2s;
}
button:hover {
    transform: scale(1.05);
}`,
        'app.js': `// Basit interaktif sayaç
let count = 0;
const btn = document.getElementById('counterBtn');
if (btn) {
    btn.addEventListener('click', () => {
        count++;
        btn.textContent = 'Tıkla: ' + count;
    });
}`
    };

    const newProject = {
        id,
        name,
        files: defaultFiles,
        messages: [
            {
                role: 'assistant',
                content: `👋 **${name}** projesine hoş geldiniz! Sizin için temel \`index.html\`, \`style.css\` ve \`app.js\` dosyalarını oluşturdum. Bu projeyi geliştirmek için sol taraftaki sohbet panelinden bana direktifler verebilirsiniz.`,
                timestamp: new Date().toISOString()
            }
        ],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
    };

    state.projects[id] = newProject;
    saveProjectsToStorage(state.projects);
    
    // Auto enter workspace
    openProjectWorkspace(id);
    showToast('Proje oluşturuldu', 'success');
}

function deleteProject(projectId) {
    if (confirm('Bu projeyi silmek istediğinizden emin misiniz?')) {
        delete state.projects[projectId];
        saveProjectsToStorage(state.projects);
        if (state.currentProjectId === projectId) {
            openProjectsDashboard();
        } else {
            renderProjectsDashboard();
            renderProjectsSubmenu();
        }
        showToast('Proje silindi', 'success');
    }
}

function openProjectWorkspace(projectId) {
    state.currentProjectId = projectId;
    const project = state.projects[projectId];
    if (!project) return;

    // View toggles
    DOM.emptyState.style.display = 'none';
    DOM.chatMessages.style.display = 'none';
    $('#inputArea').style.display = 'none';
    DOM.projectsDashboard.style.display = 'none';
    DOM.projectWorkspace.style.display = 'flex';

    if (DOM.workspaceProjectName) {
        DOM.workspaceProjectName.textContent = project.name;
    }

    // Default select active file
    state.activeProjectFile = 'index.html';
    state.projectTab = 'code';

    renderFileTree();
    renderProjectChats();
    switchProjectTab('code');
    renderProjectCode();
    renderProjectsSubmenu();
    closeSidebar();
}

function closeProjectWorkspace() {
    openProjectsDashboard();
}

function renderFileTree() {
    if (!DOM.projectFileTree) return;
    const project = state.projects[state.currentProjectId];
    if (!project || !project.files) return;

    DOM.projectFileTree.innerHTML = Object.keys(project.files).map(fileName => `
        <div class="file-tree-item ${fileName === state.activeProjectFile ? 'active' : ''}" onclick="selectProjectFile('${fileName}')">
            <span>📄</span>
            <span>${fileName}</span>
        </div>
    `).join('');
}

function selectProjectFile(fileName) {
    state.activeProjectFile = fileName;
    renderFileTree();
    renderProjectCode();
}

function renderProjectCode() {
    if (!DOM.projectCodeBlock) return;
    const project = state.projects[state.currentProjectId];
    if (!project) return;

    const fileContent = project.files[state.activeProjectFile] || '';
    DOM.projectCodeBlock.textContent = fileContent;
    
    // Setup proper language badge
    if (DOM.activeFileBadge) {
        DOM.activeFileBadge.textContent = state.activeProjectFile;
    }

    const extension = state.activeProjectFile.split('.').pop();
    DOM.projectCodeBlock.className = `language-${extension === 'js' ? 'javascript' : extension}`;
    hljs.highlightElement(DOM.projectCodeBlock);
}

function switchProjectTab(tab) {
    state.projectTab = tab;
    
    if (tab === 'code') {
        DOM.tabCodeBtn.classList.add('active');
        DOM.tabPreviewBtn.classList.remove('active');
        DOM.projectCodeContainer.style.display = 'block';
        DOM.projectPreviewContainer.style.display = 'none';
    } else {
        DOM.tabPreviewBtn.classList.add('active');
        DOM.tabCodeBtn.classList.remove('active');
        DOM.projectCodeContainer.style.display = 'none';
        DOM.projectPreviewContainer.style.display = 'block';
        renderProjectPreview();
    }
}

let activeBlobUrls = [];
function clearActiveBlobUrls() {
    activeBlobUrls.forEach(url => URL.revokeObjectURL(url));
    activeBlobUrls = [];
}

function renderProjectPreview() {
    if (!DOM.projectPreviewIframe) return;
    const project = state.projects[state.currentProjectId];
    if (!project || !project.files) return;

    clearActiveBlobUrls();

    // Map of original filename to blob URL
    const fileUrls = {};

    // 1. First, create blob URLs for all non-HTML files
    Object.entries(project.files).forEach(([fileName, content]) => {
        if (fileName === 'index.html') return;
        
        let type = 'text/plain';
        if (fileName.endsWith('.css')) type = 'text/css';
        else if (fileName.endsWith('.js')) type = 'text/javascript';
        else if (fileName.endsWith('.json')) type = 'application/json';
        else if (fileName.endsWith('.svg')) type = 'image/svg+xml';
        
        const blob = new Blob([content], { type });
        const url = URL.createObjectURL(blob);
        activeBlobUrls.push(url);
        fileUrls[fileName] = url;
    });

    // 2. Get index.html content
    let htmlContent = project.files['index.html'] || '';

    // 3. Replace references of all other files in index.html
    Object.entries(fileUrls).forEach(([fileName, url]) => {
        // Escape filename for RegExp matching (e.g. style.css -> style\.css)
        const escapedName = fileName.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        
        // Match href="...", src="..." or similar pointing to this file.
        // It matches style.css, ./style.css, /style.css, and folders static/css/style.css
        const regexStr = `(href|src|data)\\s*=\\s*["'](?:[^"']*/)?` + escapedName + `["']`;
        const regex = new RegExp(regexStr, 'gi');
        htmlContent = htmlContent.replace(regex, `$1="${url}"`);
    });

    const htmlBlob = new Blob([htmlContent], { type: 'text/html' });
    const htmlUrl = URL.createObjectURL(htmlBlob);
    activeBlobUrls.push(htmlUrl);

    DOM.projectPreviewIframe.src = htmlUrl;
}

function renderProjectChats() {
    if (!DOM.projectChatMessages) return;
    const project = state.projects[state.currentProjectId];
    if (!project) return;

    DOM.projectChatMessages.innerHTML = '';
    project.messages.forEach(m => {
        const isUser = m.role === 'user';
        const msgDiv = document.createElement('div');
        msgDiv.className = `message message-${m.role}`;
        msgDiv.style.padding = '10px';
        msgDiv.style.borderRadius = '8px';
        msgDiv.style.margin = '4px 0';
        msgDiv.style.background = isUser ? 'rgba(124, 58, 237, 0.08)' : 'rgba(255,255,255,0.02)';
        msgDiv.style.border = '1px solid ' + (isUser ? 'rgba(124, 58, 237, 0.15)' : 'rgba(255,255,255,0.04)');
        
        const contentHtml = isUser ? escapeHtml(m.content) : renderMarkdown(formatThinkTags(m.content));
        
        msgDiv.innerHTML = `
            <div style="font-size:0.75rem; color:var(--text-muted); margin-bottom:4px; font-weight:600;">${isUser ? 'Kullanıcı' : 'GaziGPT'}</div>
            <div class="message-body" style="font-size:0.85rem;">${contentHtml}</div>
        `;
        DOM.projectChatMessages.appendChild(msgDiv);
    });
    
    DOM.projectChatMessages.scrollTop = DOM.projectChatMessages.scrollHeight;
}

function buildProjectContext(project) {
    if (!project?.files || typeof project.files !== 'object') return '';
    const maxPerFile = 24000;
    const maxTotal = 90000;
    let total = 0;
    const sections = [];

    for (const [fileName, rawContent] of Object.entries(project.files)) {
        if (total >= maxTotal) break;
        const content = String(rawContent ?? '');
        const remaining = maxTotal - total;
        const limit = Math.min(maxPerFile, remaining);
        const clipped = content.length > limit;
        const visible = content.slice(0, limit);
        sections.push(`[DOSYA: ${fileName}${fileName === state.activeProjectFile ? ' | AKTİF DOSYA' : ''}]\n${visible}${clipped ? '\n[Bu dosyanın devamı bağlam sınırı nedeniyle kesildi.]' : ''}`);
        total += visible.length;
    }

    return `[PROJE BAĞLAMI]
Proje: ${project.name || 'Adsız proje'}
Aktif dosya: ${state.activeProjectFile || 'index.html'}
Aşağıdaki dosyalar çalışma alanındaki güncel içeriklerdir. Kod önerirken mevcut yapıyı koru; dosya değiştireceksen dosya adını açıkça belirt ve tamamlanmış kod bloğu ver.

${sections.join('\n\n')}
[PROJE BAĞLAMI SONU]`;
}

async function sendProjectMessage() {
    const text = DOM.projectMessageInput.value.trim();
    if ((!text && !state.attachedFile) || state.isLoading) return;

    state.isLoading = true;
    DOM.projectSendBtn.disabled = true;
    DOM.projectMessageInput.value = '';

    const project = state.projects[state.currentProjectId];
    if (!project) { state.isLoading = false; DOM.projectSendBtn.disabled = false; return; }

    // Dosya eki
    const attachedFile = state.attachedFile;
    let fileContent = '';
    
    // Save image data and clear preview
    const rawImageData = attachedFile && attachedFile.isImage ? attachedFile.content : "";
    clearFileAttachment();

    // Save user message with attachment preview indicator if needed
    let userMsgContent = text;
    if (attachedFile) {
        userMsgContent = `${attachedFile.isImage ? '🖼️ [Görsel: ' : '📎 [Dosya: '}${attachedFile.name}]\n\n${text}`;
    }

    project.messages.push({
        role: 'user',
        content: userMsgContent,
        timestamp: new Date().toISOString()
    });
    saveProjectsToStorage(state.projects);
    renderProjectChats();

    // Show temporary typing indicator
    const typingDiv = document.createElement('div');
    typingDiv.id = 'projectTypingIndicator';
    typingDiv.style.cssText = 'padding:10px; opacity:0.6; font-size:0.8rem;';
    typingDiv.textContent = 'GaziGPT yazıyor...';
    DOM.projectChatMessages.appendChild(typingDiv);
    DOM.projectChatMessages.scrollTop = DOM.projectChatMessages.scrollHeight;

    // Eğer görsel eklenmişse önce analiz et (sadece GaziGPT Hyper değilse)
    if (attachedFile && attachedFile.isImage) {
        const isOllama120b = (state.selectedModel === 'GaziGPT Hyper');
        if (isOllama120b) {
            fileContent = '';
        } else {
            typingDiv.textContent = '🔍 Görsel analiz ediliyor...';
            try {
                const analyzeRes = await fetch('/api/analyze-image', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image_data: rawImageData, filename: attachedFile.name }),
                });
                const analyzeData = await analyzeRes.json();
                if (analyzeData.success) {
                    fileContent = `\n\n--- Eklenen Gorsel Analizi ---\n${analyzeData.description}\n--- Gorsel Analizi Sonu ---`;
                } else {
                    fileContent = `\n\n--- Gorsel analizi basarisiz: ${analyzeData.error || 'Bilinmeyen hata'} ---`;
                }
            } catch (err) {
                fileContent = `\n\n--- Gorsel analizi baglanti hatasi: ${err.message} ---`;
            }
        }
    } else if (attachedFile) {
        fileContent = attachedFile.content;
    }

    typingDiv.textContent = 'GaziGPT yazıyor...';

    let fullText = '';
    state.abortController = new AbortController();

    try {
        // The current project message was just stored; send the enriched
        // version once so the model sees one clear request plus file context.
        const messagesPayload = project.messages.slice(0, -1)
            .map(m => ({ role: m.role, content: m.content }));
        const projectContext = buildProjectContext(project);
        let fullUserMsg = [projectContext, text].filter(Boolean).join('\n\n');
        if (fileContent) {
            fullUserMsg += `\n\n--- Ekli Dosya Icerigi ---\n${fileContent}\n--- Dosya Sonu ---`;
        }
        messagesPayload.push({ role: "user", content: fullUserMsg });

        typingDiv.remove();

        // Setup streaming block
        const responseDiv = document.createElement('div');
        responseDiv.className = 'message message-assistant';
        responseDiv.style.cssText = 'padding:10px; border-radius:8px; margin:4px 0; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.04);';
        responseDiv.innerHTML = `
            <div style="font-size:0.75rem; color:var(--text-muted); margin-bottom:4px; font-weight:600;">GaziGPT</div>
            <div class="message-body" style="font-size:0.85rem;"></div>
        `;
        DOM.projectChatMessages.appendChild(responseDiv);
        const bodyEl = responseDiv.querySelector('.message-body');

        await executeGaziGPTStreamDirect({
            messages: messagesPayload,
            message: text,
            file_content: fileContent,
            image_data: rawImageData,
            model: state.selectedModel,
            effort: state.selectedEffort,
            agent: state.agentMode || state.activeGaziGPT?.researchMode === true,
            deep_research: state.activeGaziGPT?.researchMode === true,
            gazi_gpt_profile: serializeGaziGptProfile(state.activeGaziGPT),
            signal: state.abortController.signal
        }, (ev) => {
            if (ev.type === 'chunk') {
                fullText += (ev.content || '');
                bodyEl.innerHTML = renderMarkdown(formatThinkTags(fullText));
                DOM.projectChatMessages.scrollTop = DOM.projectChatMessages.scrollHeight;
                extractAndSaveCodeBlocks(fullText);
            }
        }, (err) => {
            throw err;
        }, (successfulTarget) => {
            if (fullText.trim()) {
                const provider = successfulTarget ? successfulTarget.provider : "";
                registerUsage(state.selectedModel, provider);
            }
            bodyEl.innerHTML = renderMarkdown(formatThinkTags(fullText));
        });

        // Final save
        project.messages.push({
            role: 'assistant',
            content: fullText,
            timestamp: new Date().toISOString()
        });
        project.updated_at = new Date().toISOString();
        state.projects[project.id] = project;
        saveProjectsToStorage(state.projects);

        // Highlight any code
        responseDiv.querySelectorAll('pre code').forEach(block => hljs.highlightElement(block));
        
        // Final code rendering on completion
        extractAndSaveCodeBlocks(fullText);
        renderProjectCode();
        if (state.projectTab === 'preview') {
            renderProjectPreview();
        }

    } catch (err) {
        typingDiv.remove();
        showToast('Bağlantı hatası: ' + err.message, 'error');
    }

    state.isLoading = false;
    DOM.projectSendBtn.disabled = false;
}

function extractAndSaveCodeBlocks(text) {
    if (!text) return;
    const project = state.projects[state.currentProjectId];
    if (!project) return;

    // RegEx to find markdown code blocks: ```[lang]\n[code]```
    const regex = /```(html|css|js|javascript|xml)?\s*\n([\s\S]*?)(?:```|$)/gi;
    let match;
    let updated = false;

    while ((match = regex.exec(text)) !== null) {
        const lang = (match[1] || '').toLowerCase();
        let code = match[2] || '';

        // Determine filename
        let filename = '';
        
        // 1. Look for explicit comment header like "/* File: style.css */" or "<!-- File: index.html -->"
        const fileCommentMatch = code.match(/(?:\/\*|<!--|\/\/)\s*File:\s*([a-zA-Z0-9_\-\.]+)\s*(?:\*\/|-->)?/i);
        if (fileCommentMatch && fileCommentMatch[1]) {
            filename = fileCommentMatch[1].trim();
        } else {
            // 2. Default fallback based on language type
            if (lang === 'html' || lang === 'xml') {
                filename = 'index.html';
            } else if (lang === 'css') {
                filename = 'style.css';
            } else if (lang === 'js' || lang === 'javascript') {
                filename = 'app.js';
            }
        }

        if (filename && code.trim().length > 0) {
            // Clean up any stray comments indicating the file path if it was match-based
            project.files[filename] = code;
            updated = true;
        }
    }

    if (updated) {
        state.projects[project.id] = project;
        saveProjectsToStorage(state.projects);
    }
}
