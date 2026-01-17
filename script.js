const MULTI_SELECT_CATEGORIES = ["Genre", "Supporting Character", "Theme & Event"];
let searchIndex = [];
let currentTab = 'generator'; 
let generatedScriptsCache = []; // Stores the current batch of 10 scripts
let pinnedScripts = []; // Stores saved scripts

// --- LOCALIZATION VARIABLES ---
let localizationMap = {}; // Stores ID -> "Clean Name"
let currentLanguage = 'English';

// --- NEW: PROFILE STATE ---
let currentGenProfile = 'custom'; // 'custom' or 'starting'

window.onload = async function() {
    try {
        await changeLanguage('English', false); 
        await loadExternalData();
        initializeSelectors('advertisers');
        initializeSelectors('synergy');
        
        // Init generator tab selectors (Locked and Excluded)
        initializeSelectors('generator'); 
        initializeSelectors('excluded');

        buildSearchIndex();
        setupSearchListeners();
        setupScoreSync(); 
        setupGeneratorControls(); 
        
        // Setup Distribution Calculator (Immediate Interaction)
        setupDistributionLogic();

        // Initialize Default Profile
        setGeneratorProfile('custom');
        
        // Initialize My Tags
        loadMyTags();
        
        // RENDER PINNED SECTION IMMEDIATELY (To show Save/Load buttons)
        renderPinnedScripts();

        // Init tag usage monitor
        renderTagUsageSummary();
        renderGenerateUnused();
        
        // Explicitly render My Tags display (in case it's the default tab)
        renderMyTagsDisplay();

        console.log("Initialization Complete.");
    } catch (error) {
        console.error("Failed to load data:", error);
    }
};

/* =========================================================================
   TAG USAGE SUMMARY
   ========================================================================= */

function getTrackedScriptsForUsage() {
    const seen = new Set();
    const combined = [];
    pinnedScripts.forEach(s => {
        if (!s || !s.uniqueId) return;
        const key = String(s.uniqueId);
        if (seen.has(key)) return;
        seen.add(key);
        combined.push(s);
    });
    return combined;
}

function computeTagUsageSummary() {
    const usage = new Map();
    const scripts = getTrackedScriptsForUsage();
    const owned = new Set(myTags || []);

    scripts.forEach(script => {
        (script.tags || []).forEach(tag => {
            if (!tag || !tag.id) return;
            if (owned.size && !owned.has(tag.id)) return;
            const current = usage.get(tag.id) || 0;
            usage.set(tag.id, current + 1);
        });
    });

    const highUsage = Array.from(usage.entries())
        .filter(([, count]) => count > 1)
        .map(([id, count]) => ({
            id,
            count,
            name: GAME_DATA.tags[id]?.name || beautifyTagName(id)
        }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

    const unused = [...owned]
        .filter(id => !usage.has(id))
        .sort((a, b) => {
            const nameA = GAME_DATA.tags[a]?.name || a;
            const nameB = GAME_DATA.tags[b]?.name || b;
            return nameA.localeCompare(nameB);
        });

    return { highUsage, unused, totalScripts: scripts.length };
}

function renderTagUsageSummary() {
    const banner = document.getElementById('tagUsageBanner');
    const highRow = document.getElementById('highUsageTags');
    const unusedRow = document.getElementById('unusedTags');
    const meta = document.getElementById('tagUsageMeta');

    if (!banner || !highRow || !unusedRow || !meta || !GAME_DATA.tags) return;

    const summary = computeTagUsageSummary();
    meta.textContent = summary.totalScripts > 0
        ? `Tracking ${summary.totalScripts} script${summary.totalScripts === 1 ? '' : 's'}`
        : 'No scripts tracked yet.';

    highRow.innerHTML = '';
    if (summary.highUsage.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'usage-empty';
        empty.textContent = 'None above 2 uses yet.';
        highRow.appendChild(empty);
    } else {
        summary.highUsage.slice(0, 24).forEach(item => {
            const pill = document.createElement('span');
            
            // Determine severity class based on count
            let severityClass = 'hot';
            if (item.count === 2) {
                severityClass = 'warning-low'; // Yellow
            } else if (item.count === 3) {
                severityClass = 'warning-medium'; // Orange
            } else if (item.count >= 4) {
                severityClass = 'warning-high'; // Red
            }
            
            pill.className = `usage-pill ${severityClass}`;
            pill.textContent = `${item.name} (${item.count})`;
            highRow.appendChild(pill);
        });
    }

    unusedRow.innerHTML = '';
    if (summary.unused.length === 0) {
        const filled = document.createElement('span');
        filled.className = 'usage-empty';
        filled.textContent = 'All tags have been used at least once.';
        unusedRow.appendChild(filled);
    } else {
        const limit = 24;
        summary.unused.slice(0, limit).forEach(id => {
            const pill = document.createElement('span');
            pill.className = 'usage-pill muted';
            pill.textContent = GAME_DATA.tags[id]?.name || beautifyTagName(id);
            unusedRow.appendChild(pill);
        });
        if (summary.unused.length > limit) {
            const more = document.createElement('span');
            more.className = 'usage-pill muted';
            more.textContent = `+${summary.unused.length - limit} more`;
            unusedRow.appendChild(more);
        }
    }

    banner.classList.remove('hidden');
}

function renderGenerateUnused() {
    const row = document.getElementById('generateUnusedTags');
    const meta = document.getElementById('generateUnusedMeta');
    if(!row || !meta || !GAME_DATA.tags) return;

    const summary = computeTagUsageSummary();
    meta.textContent = summary.totalScripts > 0
        ? `Tracking ${summary.totalScripts} saved script${summary.totalScripts === 1 ? '' : 's'}`
        : 'No scripts tracked yet.';

    row.innerHTML = '';
    if (summary.unused.length === 0) {
        const filled = document.createElement('span');
        filled.className = 'usage-empty';
        filled.textContent = summary.totalScripts === 0
            ? 'Generate and save scripts to see gaps.'
            : 'All owned tags have been used at least once.';
        row.appendChild(filled);
    } else {
        const limit = 24;
        summary.unused.slice(0, limit).forEach(id => {
            const pill = document.createElement('span');
            pill.className = 'usage-pill muted';
            pill.textContent = GAME_DATA.tags[id]?.name || beautifyTagName(id);
            row.appendChild(pill);
        });
        if (summary.unused.length > limit) {
            const more = document.createElement('span');
            more.className = 'usage-pill muted';
            more.textContent = `+${summary.unused.length - limit} more`;
            row.appendChild(more);
        }
    }
}

/* =========================================================================
   PROFILE MANAGEMENT
   ========================================================================= */

function setGeneratorProfile(profileName) {
    currentGenProfile = profileName;

    // 1. Update Buttons Visual State
    document.getElementById('btn-profile-custom').classList.remove('active');
    document.getElementById('btn-profile-starting').classList.remove('active');
    document.getElementById(`btn-profile-${profileName}`).classList.add('active');

    // 2. Update Description Text
    const descText = document.getElementById('profile-desc-text');
    if (profileName === 'starting') {
        descText.innerHTML = "Only <strong style='color:var(--accent);'>Starting Tags</strong> are available. Everything else is moved to Excluded.";
    } else {
        descText.innerHTML = "All tags are available. You can manually exclude tags below.";
    }

    // 3. Handle Exclusion Logic
    if (profileName === 'starting') {
        populateExcludedForStartingProfile();
    } else {
        // Custom: Reset exclusions
        initializeSelectors('excluded'); 
    }
}

function populateExcludedForStartingProfile() {
    initializeSelectors('excluded');
    const whitelist = new Set(GAME_DATA.starterWhitelist || []);
    const allTags = Object.values(GAME_DATA.tags);
    const container = document.getElementById('selectors-container-excluded');
    
    container.style.display = 'none'; // Performance optimization
    allTags.forEach(tag => {
        if (!whitelist.has(tag.id)) {
            addDropdown(tag.category, tag.id, 'excluded');
        }
    });
    container.style.display = 'grid'; 
}

/* =========================================================================
   MY TAGS MANAGER
   ========================================================================= */

let myTags = new Set(); // Current user's tags

function initMyTagsDefault() {
    if (confirm('Reset My Tags to default starter tags?')) {
        myTags = new Set(GAME_DATA.starterWhitelist || []);
        localStorage.setItem('myTags', JSON.stringify([...myTags]));
        renderMyTagsDisplay();
    }
}

function loadMyTags() {
    const saved = localStorage.getItem('myTags');
    if (saved) {
        myTags = new Set(JSON.parse(saved));
    } else {
        myTags = new Set(GAME_DATA.starterWhitelist || []);
        saveMyTags();
    }
}

function saveMyTags() {
    localStorage.setItem('myTags', JSON.stringify([...myTags]));
}

function toggleMyTag(tagId) {
    if (myTags.has(tagId)) {
        myTags.delete(tagId);
    } else {
        myTags.add(tagId);
    }
    saveMyTags();
    renderMyTagsDisplay();
}

function renderMyTagsDisplay() {
    const container = document.getElementById('myTagsDisplay');
    if (!container) return;
    
    const categoryOrder = [
        "Genre", "Setting", "Protagonist", "Antagonist", "Supporting Character", "Theme & Event", "Finale"
    ];
    
    container.innerHTML = '';
    
    categoryOrder.forEach(category => {
        const tagsInCat = Object.values(GAME_DATA.tags).filter(t => t.category === category);
        if (tagsInCat.length === 0) return;
        
        const colors = getCategoryColorClass(category);
        const categoryDiv = document.createElement('div');
        categoryDiv.className = 'card';
        categoryDiv.style.cssText = `border-left: 4px solid ${colors.border};`;
        
        const header = document.createElement('h3');
        header.style.cssText = `margin-top: 0; margin-bottom: 15px; color: ${colors.border};`;
        header.innerText = category;
        categoryDiv.appendChild(header);
        
        const tagsGrid = document.createElement('div');
        tagsGrid.style.cssText = 'display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 8px;';
        
        tagsInCat.sort((a, b) => a.name.localeCompare(b.name)).forEach(tag => {
            const button = document.createElement('button');
            const isOwned = myTags.has(tag.id);
            const tagColors = getCategoryColorClass(tag.category);
            
            button.style.cssText = `
                padding: 8px 12px;
                border-radius: 6px;
                border: 2px solid ${isOwned ? tagColors.border : 'var(--border)'};
                background: ${isOwned ? tagColors.bg : '#252525'};
                color: ${isOwned ? tagColors.border : 'var(--text-main)'};
                font-weight: ${isOwned ? '700' : '500'};
                cursor: pointer;
                font-size: 0.85rem;
                transition: all 0.2s;
                text-align: center;
                word-break: break-word;
            `;
            
            button.innerText = tag.name;
            button.title = `Click to ${isOwned ? 'remove' : 'add'}`;
            
            button.addEventListener('click', () => toggleMyTag(tag.id));
            button.addEventListener('mouseenter', () => {
                button.style.borderColor = tagColors.hover;
                button.style.transform = 'translateY(-2px)';
            });
            button.addEventListener('mouseleave', () => {
                button.style.borderColor = isOwned ? tagColors.border : 'var(--border)';
                button.style.transform = 'translateY(0)';
            });
            
            tagsGrid.appendChild(button);
        });
        
        categoryDiv.appendChild(tagsGrid);
        container.appendChild(categoryDiv);
    });
}

function setupMyTagsSearch() {
    const searchInput = document.getElementById('myTagsSearch');
    const resultsDiv = document.getElementById('myTagsSearchResults');
    
    if (!searchInput) return;
    
    let searchTimeout;
    
    searchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase().trim();
        
        if (query.length === 0) {
            resultsDiv.classList.add('hidden');
            return;
        }
        
        // Clear previous timeout
        clearTimeout(searchTimeout);
        
        // Show loading state
        resultsDiv.classList.remove('hidden');
        resultsDiv.innerHTML = '<div style="padding: 10px; color: #888; text-align: center;"><span style="animation: pulse 1.5s ease-in-out infinite;">Searching...</span></div>';
        
        // Debounce search for better performance
        searchTimeout = setTimeout(() => {
            const matches = Object.values(GAME_DATA.tags).filter(tag =>
                tag.name.toLowerCase().includes(query) ||
                tag.category.toLowerCase().includes(query)
            ).slice(0, 15);
            
            resultsDiv.innerHTML = '';
            
            if (matches.length === 0) {
                resultsDiv.innerHTML = '<div style="padding: 10px; color: #888;">No tags found</div>';
                return;
            }
            
            matches.forEach(tag => {
                const item = document.createElement('div');
                const isOwned = myTags.has(tag.id);
                
                item.style.cssText = `
                    padding: 10px;
                    border-bottom: 1px solid var(--border);
                    cursor: pointer;
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    transition: all 0.2s;
                `;
                
                item.innerHTML = `
                    <span><strong>${tag.name}</strong> <small style="color: #888;">${tag.category}</small></span>
                    <span style="font-size: 0.8rem; color: ${isOwned ? 'var(--success)' : '#888'}; font-weight: 700;">
                        ${isOwned ? '✓ Own' : '+ Add'}
                    </span>
                `;
                
                item.addEventListener('click', () => toggleMyTag(tag.id));
                item.addEventListener('mouseenter', () => {
                    item.style.background = '#252525';
                });
                item.addEventListener('mouseleave', () => {
                    item.style.background = 'transparent';
                });
                
                resultsDiv.appendChild(item);
            });
        }, 200); // 200ms debounce delay
    });
}

function exportMyTags() {
    const data = {
        timestamp: new Date().toISOString(),
        tags: [...myTags]
    };
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-tags-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

function importMyTags() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const data = JSON.parse(event.target.result);
                if (Array.isArray(data.tags) || Array.isArray(data)) {
                    const tags = Array.isArray(data.tags) ? data.tags : data;
                    myTags = new Set(tags);
                    saveMyTags();
                    renderMyTagsDisplay();
                    alert('My Tags imported successfully!');
                } else {
                    alert('Invalid file format');
                }
            } catch (err) {
                alert('Error reading file: ' + err.message);
            }
        };
        reader.readAsText(file);
    });
    input.click();
}

/* =========================================================================
   MY SCRIPTS MANAGER - Beautiful alternative to Script Generator
   ========================================================================= */

let myScriptsLocked = new Set();  // Tag IDs locked for My Scripts
let myScriptsExcluded = new Set(); // Tag IDs excluded for My Scripts

function resetMyScriptsSelections(type) {
    if (type === 'locked') {
        myScriptsLocked.clear();
    } else {
        myScriptsExcluded.clear();
    }
    renderMyScriptsInterface();
}

function toggleMyScriptsExcluded() {
    const content = document.getElementById('myScriptsExcludedContent');
    const toggle = document.getElementById('myScriptsExcludedToggle');
    
    if (content.classList.contains('collapsed')) {
        content.classList.remove('collapsed');
        toggle.style.transform = 'rotate(0deg)';
        content.style.display = 'block';
    } else {
        content.classList.add('collapsed');
        toggle.style.transform = 'rotate(-90deg)';
        content.style.display = 'none';
    }
}

// Color palette for category groups
function getCategoryColorClass(category) {
    const colorMap = {
        'Genre': { border: '#5b9dd9', hover: '#7fb3e8', bg: 'rgba(91, 157, 217, 0.1)' },
        'Setting': { border: '#5b9dd9', hover: '#7fb3e8', bg: 'rgba(91, 157, 217, 0.1)' },
        'Protagonist': { border: '#c77dda', hover: '#da9ae8', bg: 'rgba(199, 125, 218, 0.1)' },
        'Antagonist': { border: '#c77dda', hover: '#da9ae8', bg: 'rgba(199, 125, 218, 0.1)' },
        'Supporting Character': { border: '#c77dda', hover: '#da9ae8', bg: 'rgba(199, 125, 218, 0.1)' },
        'Theme & Event': { border: '#f5a623', hover: '#f9c74f', bg: 'rgba(245, 166, 35, 0.1)' },
        'Finale': { border: '#f5a623', hover: '#f9c74f', bg: 'rgba(245, 166, 35, 0.1)' }
    };
    return colorMap[category] || { border: 'var(--border)', hover: '#555', bg: 'transparent' };
}

function createCategorySection(categories, container, isLocked) {
    const row = document.createElement('div');
    row.style.cssText = 'background: #252525; padding: 15px; border-radius: 8px; border-left: 3px solid #333; display: flex; flex-direction: column; gap: 12px; margin-bottom: 15px;';
    
    categories.forEach(category => {
        const tagsInCat = Object.values(GAME_DATA.tags)
            .filter(t => t.category === category && myTags.has(t.id))
            .sort((a, b) => a.name.localeCompare(b.name));
        
        if (tagsInCat.length === 0) return;
        
        const header = document.createElement('h4');
        header.style.cssText = 'margin: 0 0 10px 0; color: #fff; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;';
        const displayCategory = category === 'Supporting Character' ? 'Supporting' : category;
        header.innerText = displayCategory;
        row.appendChild(header);
        
        const tagsWrapper = document.createElement('div');
        tagsWrapper.style.cssText = 'display: flex; flex-wrap: wrap; gap: 8px;';
        
        tagsInCat.forEach(tag => {
            const isActive = isLocked ? myScriptsLocked.has(tag.id) : myScriptsExcluded.has(tag.id);
            const button = document.createElement('button');
            const colors = getCategoryColorClass(category);
            
            const borderColor = isActive ? (isLocked ? '#4cd964' : '#ff3b30') : colors.border;
            const bgColor = isActive ? (isLocked ? 'rgba(76, 217, 100, 0.15)' : 'rgba(255, 59, 48, 0.15)') : '#1a1a1a';
            const textColor = isActive ? (isLocked ? '#4cd964' : '#ff3b30') : 'var(--text-main)';
            const actionColor = isLocked ? '#4cd964' : '#ff3b30';
            
            button.style.cssText = `
                padding: 8px 12px;
                border-radius: 6px;
                border: 2px solid ${borderColor};
                background: ${bgColor};
                color: ${textColor};
                font-weight: ${isActive ? '700' : '500'};
                cursor: pointer;
                font-size: 0.85rem;
                transition: all 0.2s;
                text-align: center;
                word-break: break-word;
                box-shadow: ${isActive ? `0 0 12px ${actionColor}33` : 'none'};
                flex-shrink: 0;
            `;
            
            button.innerText = tag.name;
            button.title = isLocked ? `Click to ${isActive ? 'unlock' : 'lock'}` : `Click to ${isActive ? 'allow' : 'ban'}`;
            
            button.addEventListener('click', () => {
                if (isLocked) {
                    toggleMyScriptLock(tag.id);
                } else {
                    toggleMyScriptExclude(tag.id);
                }
            });
            
            button.addEventListener('mouseenter', () => {
                button.style.borderColor = isActive ? actionColor : colors.hover;
                button.style.boxShadow = `0 0 12px ${isActive ? actionColor : colors.hover}33`;
                button.style.transform = 'translateY(-2px)';
            });
            
            button.addEventListener('mouseleave', () => {
                button.style.borderColor = borderColor;
                button.style.boxShadow = isActive ? `0 0 12px ${actionColor}33` : 'none';
                button.style.transform = 'translateY(0)';
            });
            
            tagsWrapper.appendChild(button);
        });
        
        row.appendChild(tagsWrapper);
    });
    
    if (row.children.length > 0) {
        container.appendChild(row);
    }
}

function toggleMyScriptLock(tagId) {
    if (myScriptsLocked.has(tagId)) {
        myScriptsLocked.delete(tagId);
    } else {
        myScriptsLocked.add(tagId);
    }
    updateMyScriptsTagsRequired();
    renderMyScriptsInterface();
}

function toggleMyScriptExclude(tagId) {
    if (myScriptsExcluded.has(tagId)) {
        myScriptsExcluded.delete(tagId);
    } else {
        myScriptsExcluded.add(tagId);
    }
    renderMyScriptsInterface();
}

function initMyScriptsTab() {
    myScriptsLocked.clear();
    myScriptsExcluded.clear();
    renderMyScriptsInterface();
    setupMyScriptsSliders();

    // Ensure excluded section starts collapsed
    const excludedContent = document.getElementById('myScriptsExcludedContent');
    const excludedToggle = document.getElementById('myScriptsExcludedToggle');
    if (excludedContent) {
        excludedContent.classList.add('collapsed');
        excludedContent.style.display = 'none';
    }
    if (excludedToggle) {
        excludedToggle.style.transform = 'rotate(-90deg)';
    }
}

function renderMyScriptsInterface() {
    renderMyScriptsLocked();
    renderMyScriptsExcluded();
}

function renderMyScriptsLocked() {
    const container = document.getElementById('myScriptsLockedContainer');
    if (!container) return;
    
    container.innerHTML = '';
    
    // One category per row
    const categories = ["Genre", "Setting", "Protagonist", "Antagonist", "Supporting Character", "Theme & Event", "Finale"];
    categories.forEach(category => {
        createCategorySection([category], container, true);
    });
}

function renderMyScriptsExcluded() {
    const container = document.getElementById('myScriptsExcludedContainer');
    if (!container) return;
    
    container.innerHTML = '';
    
    // One category per row
    const categories = ["Genre", "Setting", "Protagonist", "Antagonist", "Supporting Character", "Theme & Event", "Finale"];
    categories.forEach(category => {
        createCategorySection([category], container, false);
    });
}

function setupMyScriptsSliders() {
    const pairs = [
        { slider: 'myScriptsCompSlider', input: 'myScriptsCompInput' },
        { slider: 'myScriptsScoreSlider', input: 'myScriptsScoreInput' }
    ];
    pairs.forEach(pair => {
        const slider = document.getElementById(pair.slider);
        const input = document.getElementById(pair.input);
        
        if (!slider || !input) return;
        
        slider.addEventListener('input', (e) => {
            input.value = pair.slider.includes('Comp') ? parseFloat(e.target.value).toFixed(1) : e.target.value;
            updateSliderTrack(slider);
            updateMyScriptsTagsRequired();
        });
        input.addEventListener('input', (e) => {
            let val = parseFloat(e.target.value);
            if (pair.slider.includes('Comp')) {
                if (val > 5) val = 5;
                if (val < 1) val = 1;
                if (!isNaN(val)) {
                    slider.value = val.toFixed(1);
                }
            } else {
                if (val > 10) val = 10;
                if (val < 6) val = 6;
                if (!isNaN(val)) {
                    slider.value = val;
                }
            }
            updateSliderTrack(slider);
            updateMyScriptsTagsRequired();
        });
        updateSliderTrack(slider);
    });
    updateMyScriptsTagsRequired();
}

function updateMyScriptsTagsRequired() {
    const scoreInput = document.getElementById('myScriptsScoreInput');
    const display = document.getElementById('myScriptsTagsRequiredDisplay');
    
    if (!scoreInput || !display) return;
    
    const movieScore = parseInt(scoreInput.value) || 6;
    let tagsRequired = 8;
    
    if (movieScore >= 9) tagsRequired = 9;
    else if (movieScore >= 8) tagsRequired = 8;
    else if (movieScore >= 7) tagsRequired = 7;
    else tagsRequired = 6;
    
    display.innerText = `Requires ${tagsRequired} Story Elements (excluding Genre).`;
}

function collectTagInputsMyScripts() {
    const inputs = [];
    const categoryOrder = ["Genre", "Setting", "Protagonist", "Antagonist", "Supporting Character", "Theme & Event", "Finale"];
    
    categoryOrder.forEach(category => {
        const tagsInCat = [...myScriptsLocked]
            .map(id => GAME_DATA.tags[id])
            .filter(t => t && t.category === category);
        
        if (tagsInCat.length === 0) return;
        
        // For Genre, distribute percent evenly
        if (category === 'Genre') {
            tagsInCat.forEach(tag => {
                inputs.push({ 
                    id: tag.id, 
                    percent: 1.0 / tagsInCat.length, 
                    category: category 
                });
            });
        } else {
            tagsInCat.forEach(tag => {
                inputs.push({ 
                    id: tag.id, 
                    percent: 1.0, 
                    category: category 
                });
            });
        }
    });
    
    return inputs;
}

function generateScriptsMyScripts() {
    const targetComp = parseFloat(document.getElementById('myScriptsCompInput').value) || 4;
    const targetScore = parseInt(document.getElementById('myScriptsScoreInput').value) || 6;
    
    // Map Movie Score to Required Scoring Elements
    let targetCount = 4;
    if (targetScore === 6) targetCount = 5;
    else if (targetScore === 7) targetCount = 7;
    else if (targetScore === 8) targetCount = 8;
    else if (targetScore >= 9) targetCount = 9;
    
    // Collect locked and excluded tags
    const fixedTags = collectTagInputsMyScripts();
    
    // Create excluded array from myScripts settings
    const excludedTagObjects = [...myScriptsExcluded].map(id => ({ 
        id: id, 
        category: GAME_DATA.tags[id]?.category || '', 
        percent: 1.0 
    }));
    
    // Validate
    const scoringFixed = fixedTags.filter(t => t.category !== "Genre" && t.category !== "Setting");
    
    if (scoringFixed.length > targetCount) {
        alert(`You have locked ${scoringFixed.length} scoring elements, but the target Movie Score only allows for ~${targetCount}. Increase the target Movie Score or remove locked elements.`);
        return;
    }

    const generatedBatch = [];
    
    // Generate 10 Output Slots with myTags constraint
    for(let i=0; i<10; i++) {
        let bestCandidate = null;
        const MAX_ATTEMPTS = 50;
        
        for(let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const candidate = runGenerationAlgorithmWithConstraint(targetComp, targetCount, fixedTags, excludedTagObjects, myTags);
            
            if (!bestCandidate || candidate.stats.avgComp > bestCandidate.stats.avgComp) {
                bestCandidate = candidate;
            }
            
            if (bestCandidate.stats.avgComp >= targetComp && parseFloat(bestCandidate.stats.movieScore) > 0) {
                break;
            }
        }
        
        generatedBatch.push(bestCandidate);
    }
    
    generatedBatch.sort((a, b) => {
        const scoreA = parseFloat(a.stats.movieScore);
        const scoreB = parseFloat(b.stats.movieScore);
        if (scoreA !== scoreB) return scoreB - scoreA;
        return b.stats.avgComp - a.stats.avgComp;
    });

    generatedScriptsCache = generatedBatch;
    renderMyScriptsResults();
    renderTagUsageSummary();
    renderGenerateUnused();
}

function generateUniqueScripts() {
    const targetComp = parseFloat(document.getElementById('myScriptsCompInput').value) || 4;
    const targetScore = parseInt(document.getElementById('myScriptsScoreInput').value) || 6;
    
    // Map Movie Score to Required Scoring Elements
    let targetCount = 4;
    if (targetScore === 6) targetCount = 5;
    else if (targetScore === 7) targetCount = 7;
    else if (targetScore === 8) targetCount = 8;
    else if (targetScore >= 9) targetCount = 9;
    
    // Collect locked and excluded tags
    const fixedTags = collectTagInputsMyScripts();
    
    // Create excluded array from myScripts settings
    const excludedTagObjects = [...myScriptsExcluded].map(id => ({ 
        id: id, 
        category: GAME_DATA.tags[id]?.category || '', 
        percent: 1.0 
    }));
    
    // Validate
    const scoringFixed = fixedTags.filter(t => t.category !== "Genre" && t.category !== "Setting");
    
    if (scoringFixed.length > targetCount) {
        alert(`You have locked ${scoringFixed.length} scoring elements, but the target Movie Score only allows for ~${targetCount}. Increase the target Movie Score or remove locked elements.`);
        return;
    }

    const generatedBatch = [];
    const usedTags = new Set(); // Track all tags used across all scripts
    
    // Generate 10 unique scripts
    for(let scriptNum = 0; scriptNum < 10; scriptNum++) {
        let bestCandidate = null;
        const MAX_ATTEMPTS = 100; // More attempts for unique generation
        
        // Create a temporary set of excluded tags including used ones
        const currentExcludedIds = new Set([...excludedTagObjects.map(t => t.id), ...usedTags]);
        const currentExcludedObjects = Array.from(currentExcludedIds).map(id => ({
            id: id,
            category: GAME_DATA.tags[id]?.category || '',
            percent: 1.0
        }));
        
        for(let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const candidate = runGenerationAlgorithmWithConstraint(
                targetComp, 
                targetCount, 
                fixedTags, 
                currentExcludedObjects, 
                myTags
            );
            
            // Check if candidate uses any already-used tags
            const candidateTags = candidate.tags.map(t => t.id);
            const hasOverlap = candidateTags.some(id => usedTags.has(id));
            
            // Skip if there's overlap (shouldn't happen with our exclusion, but double-check)
            if (hasOverlap) continue;
            
            if (!bestCandidate || candidate.stats.avgComp > bestCandidate.stats.avgComp) {
                bestCandidate = candidate;
            }
            
            if (bestCandidate.stats.avgComp >= targetComp && parseFloat(bestCandidate.stats.movieScore) > 0) {
                break;
            }
        }
        
        if (bestCandidate) {
            generatedBatch.push(bestCandidate);
            
            // Add all tags from this script to the used set
            bestCandidate.tags.forEach(tag => {
                usedTags.add(tag.id);
            });
        } else {
            // If we couldn't generate a valid script, stop trying
            console.warn(`Could only generate ${scriptNum} unique scripts before running out of available tags.`);
            break;
        }
    }
    
    // Sort by quality
    generatedBatch.sort((a, b) => {
        const scoreA = parseFloat(a.stats.movieScore);
        const scoreB = parseFloat(b.stats.movieScore);
        if (scoreA !== scoreB) return scoreB - scoreA;
        return b.stats.avgComp - a.stats.avgComp;
    });

    generatedScriptsCache = generatedBatch;
    renderMyScriptsResults();
    renderTagUsageSummary();
    renderGenerateUnused();
    
    // Show summary of unique generation
    const totalTagsUsed = usedTags.size;
    const totalScriptsGenerated = generatedBatch.length;
    console.log(`Generated ${totalScriptsGenerated} unique scripts using ${totalTagsUsed} distinct tags.`);
}

function renderMyScriptsResults() {
    const container = document.getElementById('myScriptsResultsContainer');
    if (!container) return;
    
    container.innerHTML = '';
    
    if (generatedScriptsCache.length === 0) {
        container.innerHTML = '<div class="card"><p style="color: #888;">No scripts generated. Check your settings and try again.</p></div>';
        return;
    }
    
    generatedScriptsCache.forEach((script, idx) => {
        const cardElement = createScriptCardHTML(script, false);
        container.appendChild(cardElement);
    });
}

/* =========================================================================
   EXISTING LOGIC
   ========================================================================= */

async function changeLanguage(langName, shouldRender = true) {
    currentLanguage = langName;
    const fileName = `localization/${langName}.json`;
    try {
        const res = await fetch(fileName);
        if (!res.ok) throw new Error(`Could not load ${fileName}`);
        const locData = await res.json();
        localizationMap = {};
        if (locData.IdMap && locData.locStrings) {
            for (const [tagId, index] of Object.entries(locData.IdMap)) {
                if (locData.locStrings[index]) {
                    localizationMap[tagId] = locData.locStrings[index];
                }
            }
        }
        if (Object.keys(GAME_DATA.tags).length > 0) {
            updateAllTagNames();
            buildSearchIndex(); 
            if (shouldRender) {
                const savedSynergy = collectTagInputs('synergy');
                const savedAdvertisers = collectTagInputs('advertisers');
                const savedGenerator = collectTagInputs('generator');
                const savedExcluded = collectTagInputs('excluded');
                
                initializeSelectors('synergy');
                initializeSelectors('advertisers');
                initializeSelectors('generator');
                initializeSelectors('excluded');
                
                restoreSelection('synergy', savedSynergy);
                restoreSelection('advertisers', savedAdvertisers);
                restoreSelection('generator', savedGenerator);
                restoreSelection('excluded', savedExcluded);
                
                if(currentGenProfile === 'starting') {
                    populateExcludedForStartingProfile();
                }
            }
        }
    } catch (e) {
        console.error("Localization Error:", e);
    }
}

function updateAllTagNames() {
    for (const tagId in GAME_DATA.tags) {
        GAME_DATA.tags[tagId].name = beautifyTagName(tagId);
    }
}

function restoreSelection(context, savedInputs) {
    if(!savedInputs || savedInputs.length === 0) return;
    savedInputs.forEach(input => {
        const category = input.category;
        const containerId = `inputs-${category.replace(/\s/g, '-')}-${context}`;
        const container = document.getElementById(containerId);
        if(!container) return;
        const selects = container.querySelectorAll('select');
        let placed = false;
        for(let sel of selects) {
            if(sel.value === "") {
                sel.value = input.id;
                placed = true;
                break;
            }
        }
        if(!placed && MULTI_SELECT_CATEGORIES.includes(category)) {
            addDropdown(category, input.id, context);
            placed = true;
        }
    });
    if(savedInputs.some(i => i.category === 'Genre')) {
        updateGenreControls(context);
        const genreRows = document.querySelectorAll(`#inputs-Genre-${context} .genre-row`);
        const genres = savedInputs.filter(i => i.category === 'Genre');
        genreRows.forEach((row, idx) => {
            if(genres[idx]) {
                const val = Math.round(genres[idx].percent * 100);
                row.querySelector('.percent-input').value = val;
                row.querySelector('.percent-slider').value = val;
                updatePercentSliderTrack(row.querySelector('.percent-slider'));
            }
        });
    }
}

function switchTab(tabName) {
    currentTab = tabName;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.emoji-nav-btn').forEach(btn => btn.classList.remove('active'));
    
    // Update main nav buttons - find by onclick content
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const onclick = btn.getAttribute('onclick');
        if(onclick && onclick.includes(`'${tabName}'`)) {
            btn.classList.add('active');
        }
    });
    
    // Update emoji sidebar buttons - find by onclick content
    document.querySelectorAll('.emoji-nav-btn').forEach(btn => {
        const onclick = btn.getAttribute('onclick');
        if(onclick && onclick.includes(`'${tabName}'`)) {
            btn.classList.add('active');
        }
    });
    
    // Execute tab-specific logic
    if(tabName === 'myscripts') {
        loadMyTags();
        initMyScriptsTab();
    }
    else if(tabName === 'scripts') {
        renderSavedScriptsTab();
    }
    else if(tabName === 'mytags') {
        loadMyTags();
        renderMyTagsDisplay();
        setupMyTagsSearch();
        const searchInput = document.getElementById('myTagsSearch');
        if(searchInput) searchInput.focus();
    }
    
    document.querySelectorAll('.tab-content').forEach(content => content.classList.add('hidden'));
    document.getElementById(`tab-${tabName}`).classList.remove('hidden');
}

function setupScoreSync() {
    // Existing Advertiser Tab Sync
    const pairs = [
        { slider: 'comScoreSlider', input: 'comScoreInput' },
        { slider: 'artScoreSlider', input: 'artScoreInput' }
    ];
    pairs.forEach(pair => {
        const slider = document.getElementById(pair.slider);
        const input = document.getElementById(pair.input);
        slider.addEventListener('input', (e) => {
            input.value = e.target.value;
            updateSliderTrack(slider);
        });
        input.addEventListener('input', (e) => {
            let val = parseFloat(e.target.value);
            if (val > 10) val = 10;
            if (val < 0) val = 0;
            if (!isNaN(val)) {
                slider.value = val;
                updateSliderTrack(slider);
            }
        });
        updateSliderTrack(slider);
    });
}

function setupGeneratorControls() {
    // Generator Tab Sliders + Inputs
    const genCompSlider = document.getElementById('genCompSlider');
    const genCompInput = document.getElementById('genCompInput');
    
    genCompSlider.addEventListener('input', (e) => {
        genCompInput.value = parseFloat(e.target.value).toFixed(1);
        updateSliderTrack(genCompSlider, '#4cd964');
    });
    genCompInput.addEventListener('input', (e) => {
        let val = parseFloat(e.target.value);
        if (val > 5) val = 5;
        if (val < 1) val = 1;
        if (!isNaN(val)) {
            genCompSlider.value = val;
            updateSliderTrack(genCompSlider, '#4cd964');
        }
    });
    updateSliderTrack(genCompSlider, '#4cd964');

    const genScoreSlider = document.getElementById('genScoreSlider');
    const genScoreInput = document.getElementById('genScoreInput');
    const requiredTagsDisplay = document.getElementById('genTagsRequiredDisplay');

    function updateScoreDisplay(val) {
        // Update Help Text for Tag Count
        let requiredTags = 0;
        if(val <= 6) requiredTags = 4; // ~5 filled slots usually
        else if(val === 7) requiredTags = 6;
        else if(val === 8) requiredTags = 8;
        else if(val === 9) requiredTags = 9;
        else if(val === 10) requiredTags = 10;
        
        requiredTagsDisplay.innerText = `Requires ~${requiredTags} Story Elements (excluding Genre & Setting).`;
        updateSliderTrack(genScoreSlider, '#d4af37');
    }

    genScoreSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value);
        genScoreInput.value = val;
        updateScoreDisplay(val);
    });
    genScoreInput.addEventListener('input', (e) => {
        let val = parseInt(e.target.value);
        if(val > 10) val = 10;
        if(val < 6) val = 6;
        if(!isNaN(val)) {
            genScoreSlider.value = val;
            updateScoreDisplay(val);
        }
    });
    updateSliderTrack(genScoreSlider, '#d4af37');
}

function updateSliderTrack(slider, colorOverride = null) {
    const value = (slider.value - slider.min) / (slider.max - slider.min) * 100;
    const isArt = slider.classList.contains('art-slider');
    // Default logic
    let color = isArt ? '#a0a0ff' : '#d4af37'; 
    if (colorOverride) color = colorOverride;
    
    slider.style.background = `linear-gradient(to right, ${color} 0%, ${color} ${value}%, #444 ${value}%, #444 100%)`;
}

function updatePercentSliderTrack(slider) {
    const value = slider.value;
    const color = '#d4af37';
    slider.style.background = `linear-gradient(to right, ${color} 0%, ${color} ${value}%, #444 ${value}%, #444 100%)`;
}

async function loadExternalData() {
    try {
        const [tagRes, weightRes, compRes, genreRes] = await Promise.all([
            fetch('data/TagData.json'),
            fetch('data/TagsAudienceWeights.json'),
            fetch('data/TagCompatibilityData.json'),
            fetch('data/GenrePairs.json')
        ]);
        if (!tagRes.ok || !weightRes.ok) return;
        const tagDataRaw = await tagRes.json();
        const weightDataRaw = await weightRes.json();
        if (compRes.ok) GAME_DATA.compatibility = await compRes.json();
        if (genreRes.ok) GAME_DATA.genrePairs = await genreRes.json();
        for (const [tagId, data] of Object.entries(tagDataRaw)) {
            if (!weightDataRaw[tagId]) continue;
            let category = "Unknown";
            if (data.type === 0) category = "Genre";
            else if (data.type === 1) category = "Setting";
            else if (data.CategoryID) {
                switch (data.CategoryID) {
                    case "Protagonist": category = "Protagonist"; break;
                    case "Antagonist": category = "Antagonist"; break;
                    case "SupportingCharacter": category = "Supporting Character"; break;
                    case "Theme": category = "Theme & Event"; break;
                    case "Finale": category = "Finale"; break;
                    default: category = data.CategoryID;
                }
            } 
            if (tagId.startsWith("EVENTS_")) category = "Theme & Event";
            GAME_DATA.tags[tagId] = {
                id: tagId,
                name: beautifyTagName(tagId),
                category: category,
                art: parseFloat(data.artValue || 0),
                com: parseFloat(data.commercialValue || 0),
                weights: parseWeights(weightDataRaw[tagId].weights)
            };
        }
    } catch(e) {
        console.warn("External JSON load failed, relying on data.js default", e);
    }
}

function parseWeights(weightObj) {
    let clean = {};
    for (let key in weightObj) {
        clean[key] = parseFloat(weightObj[key]);
    }
    return clean;
}

function beautifyTagName(rawId) {
    if (localizationMap[rawId]) {
        return localizationMap[rawId];
    }
    let name = rawId;
    const prefixes = ["PROTAGONIST_", "ANTAGONIST_", "SUPPORTINGCHARACTER_", "THEME_", "EVENTS_", "FINALE_", "EVENT_"];
    prefixes.forEach(p => {
        if (name.startsWith(p)) name = name.substring(p.length);
    });
    return name.replace(/_/g, ' ')
               .toLowerCase()
               .split(' ')
               .map(word => word.charAt(0).toUpperCase() + word.slice(1))
               .join(' ');
}

function initializeSelectors(context) {
    const container = document.getElementById(`selectors-container-${context}`);
    container.innerHTML = ''; 
    GAME_DATA.categories.forEach(category => {
        const tagsInCategory = Object.values(GAME_DATA.tags).filter(t => 
            t.category === category
        ).sort((a, b) => a.name.localeCompare(b.name));
        if (tagsInCategory.length === 0) return;
        
        const groupDiv = document.createElement('div');
        groupDiv.className = 'category-group';
        groupDiv.id = `group-${category.replace(/\s/g, '-')}-${context}`;
        
        const header = document.createElement('div');
        header.className = 'category-header';
        const label = document.createElement('div');
        label.className = 'category-label';
        label.innerText = category;
        header.appendChild(label);
        
        // Excluded list is always multi-select for all categories
        if (context === 'excluded' || MULTI_SELECT_CATEGORIES.includes(category)) {
            const addBtn = document.createElement('button');
            addBtn.className = 'add-btn';
            addBtn.innerHTML = '+';
            addBtn.onclick = () => addDropdown(category, null, context);
            header.appendChild(addBtn);
        }
        groupDiv.appendChild(header);
        
        const inputsContainer = document.createElement('div');
        inputsContainer.className = 'inputs-container';
        inputsContainer.id = `inputs-${category.replace(/\s/g, '-')}-${context}`;
        groupDiv.appendChild(inputsContainer);
        
        container.appendChild(groupDiv);
        addDropdown(category, null, context);
    });
}

function addDropdown(category, selectedId = null, context = currentTab) {
    const containerId = `inputs-${category.replace(/\s/g, '-')}-${context}`;
    const container = document.getElementById(containerId);
    if (!container) return;
    
    // Logic for Single-select categories in 'synergy' or 'generator' (locked) context
    if (context !== 'excluded' && !MULTI_SELECT_CATEGORIES.includes(category) && container.children.length > 0) {
        const select = container.querySelector('select');
        if (selectedId) select.value = selectedId;
        return;
    }
    
    const tags = Object.values(GAME_DATA.tags).filter(t => t.category === category)
                 .sort((a, b) => a.name.localeCompare(b.name));
    const row = document.createElement('div');
    row.className = 'select-row';
    if (category === 'Genre' && context !== 'excluded') row.classList.add('genre-row'); 
    
    const select = document.createElement('select');
    select.className = 'tag-selector';
    select.dataset.category = category;
    const defOpt = document.createElement('option');
    defOpt.value = "";
    defOpt.innerText = selectedId ? "-- Select --" : `-- Select ${category} --`;
    select.appendChild(defOpt);
    tags.forEach(tag => {
        const opt = document.createElement('option');
        opt.value = tag.id;
        opt.innerText = tag.name;
        select.appendChild(opt);
    });
    if (selectedId) select.value = selectedId;
    row.appendChild(select);
    
    // Add percent slider only for Genre in Synergy/Advertisers (not Excluded or simple Lock)
    if (category === 'Genre' && context !== 'excluded') {
        const percentWrapper = document.createElement('div');
        percentWrapper.className = 'genre-percent-wrapper hidden'; 
        const numInput = document.createElement('input');
        numInput.type = 'number';
        numInput.className = 'percent-input';
        numInput.min = 0;
        numInput.max = 100;
        numInput.value = 100;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'styled-slider percent-slider';
        slider.min = 0;
        slider.max = 100;
        slider.value = 100;
        const label = document.createElement('span');
        label.innerText = '%';
        label.style.fontSize = '0.8rem';
        label.style.color = '#888';
        numInput.addEventListener('input', (e) => {
            slider.value = e.target.value;
            updatePercentSliderTrack(slider);
        });
        slider.addEventListener('input', (e) => {
            numInput.value = e.target.value;
            updatePercentSliderTrack(slider);
        });
        updatePercentSliderTrack(slider);
        percentWrapper.appendChild(slider);
        percentWrapper.appendChild(numInput);
        percentWrapper.appendChild(label);
        row.appendChild(percentWrapper);
    }
    
    if (context === 'excluded' || MULTI_SELECT_CATEGORIES.includes(category)) {
        const removeBtn = document.createElement('button');
        removeBtn.className = 'remove-btn';
        removeBtn.innerHTML = '×';
        removeBtn.onclick = () => {
            row.remove();
            if (category === 'Genre' && context !== 'excluded') updateGenreControls(context);
        };
        row.appendChild(removeBtn);
    }
    container.appendChild(row);
    if (category === 'Genre' && context !== 'excluded') {
        updateGenreControls(context);
    }
}

function updateGenreControls(context) {
    const container = document.getElementById(`inputs-Genre-${context}`);
    if (!container) return;
    const rows = container.querySelectorAll('.genre-row');
    const count = rows.length;
    const evenSplit = Math.floor(100 / count);
    rows.forEach(row => {
        const wrapper = row.querySelector('.genre-percent-wrapper');
        const input = row.querySelector('.percent-input');
        const slider = row.querySelector('.percent-slider');
        if (count > 1) {
            wrapper.classList.remove('hidden');
            if (input.value == 100 && count > 1) {
                input.value = evenSplit;
                slider.value = evenSplit;
            }
            updatePercentSliderTrack(slider);
        } else {
            wrapper.classList.add('hidden');
            input.value = 100; 
        }
    });
}

function buildSearchIndex() {
    searchIndex = Object.values(GAME_DATA.tags).map(tag => {
        return {
            id: tag.id,
            name: tag.name,
            category: tag.category
        };
    });
}

function setupSearchListeners() {
    setupSingleSearch('globalSearchAdvertisers', 'searchResultsAdvertisers', 'advertisers');
    setupSingleSearch('globalSearchSynergy', 'searchResultsSynergy', 'synergy');
}

function setupSingleSearch(inputId, resultId, context) {
    const input = document.getElementById(inputId);
    const resultsBox = document.getElementById(resultId);
    
    let searchTimeout;
    
    input.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase();
        
        if (query.length < 2) {
            resultsBox.classList.add('hidden');
            resultsBox.innerHTML = '';
            return;
        }
        
        // Clear previous timeout
        clearTimeout(searchTimeout);
        
        // Show loading state
        resultsBox.classList.remove('hidden');
        resultsBox.innerHTML = '<div class="search-item" style="color: #888; text-align: center;">Searching...</div>';
        
        // Debounce search
        searchTimeout = setTimeout(() => {
            const matches = searchIndex.filter(item => 
                item.name.toLowerCase().includes(query) || 
                item.category.toLowerCase().includes(query)
            );
            
            resultsBox.innerHTML = '';
            
            if (matches.length > 0) {
                resultsBox.classList.remove('hidden');
                matches.forEach(match => {
                    const div = document.createElement('div');
                    div.className = 'search-item';
                    div.innerHTML = `<strong>${match.name}</strong> <small>${match.category}</small>`;
                    div.onclick = () => {
                        selectTagFromSearch(match, context);
                        input.value = '';
                        resultsBox.classList.add('hidden');
                    };
                    resultsBox.appendChild(div);
                });
            } else {
                resultsBox.innerHTML = '<div class="search-item" style="color: #888;">No matches found</div>';
            }
        }, 150); // 150ms debounce
    });
    
    document.addEventListener('click', (e) => {
        if (e.target !== input && e.target !== resultsBox) {
            resultsBox.classList.add('hidden');
        }
    });
}

function selectTagFromSearch(tagObj, context) {
    const category = tagObj.category;
    const containerId = `inputs-${category.replace(/\s/g, '-')}-${context}`;
    const container = document.getElementById(containerId);
    if (!container) return;
    const selects = container.querySelectorAll('select.tag-selector');
    let filled = false;
    for (let select of selects) {
        if (select.value === "") {
            select.value = tagObj.id;
            filled = true;
            break;
        }
    }
    if (!filled) {
        if (MULTI_SELECT_CATEGORIES.includes(category)) {
            addDropdown(category, tagObj.id, context);
        } else {
            if (selects.length > 0) selects[0].value = tagObj.id;
        }
    }
    const group = document.getElementById(`group-${category.replace(/\s/g, '-')}-${context}`);
    if (group) {
        group.style.borderColor = '#d4af37';
        setTimeout(() => group.style.borderColor = '', 500);
        group.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function collectTagInputs(context) {
    const tagInputs = []; 
    
    // BLOCK 1: Handling Genres (usually with percentages)
    const genreContainer = document.getElementById(`inputs-Genre-${context}`);
    const genreRows = genreContainer ? genreContainer.querySelectorAll('.genre-row') : [];
    let totalGenreInput = 0;
    const genreData = [];
    genreRows.forEach(row => {
        const select = row.querySelector('select');
        const input = row.querySelector('.percent-input');
        if (select.value) {
            let val = parseFloat(input ? input.value : 100);
            if (isNaN(val) || val < 0) val = 0;
            totalGenreInput += val;
            genreData.push({
                id: select.value,
                inputVal: val
            });
        }
    });
    if (totalGenreInput === 0 && genreData.length > 0) totalGenreInput = 1;
    genreData.forEach(g => {
        tagInputs.push({
            id: g.id,
            percent: g.inputVal / totalGenreInput,
            category: "Genre"
        });
    });

    // BLOCK 2: Handling Everything Else (and Genres for exclusions)
    const container = document.getElementById(`selectors-container-${context}`);
    container.querySelectorAll('.tag-selector').forEach(sel => {
        // Skip genres here if they were handled in Block 1
        if (sel.dataset.category === "Genre" && context !== 'excluded') return; 

        if (sel.value) {
            tagInputs.push({
                id: sel.value,
                percent: 1.0, 
                category: sel.dataset.category
            });
        }
    });
    return tagInputs;
}

/* =========================================================================
   SCRIPT GENERATOR LOGIC
   ========================================================================= */

function generateScripts() {
    const targetComp = parseFloat(document.getElementById('genCompInput').value);
    const targetScoreInput = parseInt(document.getElementById('genScoreInput').value);
    
    // Map Movie Score to Required Scoring Elements (Excluding Genre AND Setting)
    let targetCount = 4; // Default
    if (targetScoreInput === 6) targetCount = 5; // Reaches cap 6
    else if (targetScoreInput === 7) targetCount = 7; // Reaches cap 8 (safe)
    else if (targetScoreInput === 8) targetCount = 8;
    else if (targetScoreInput >= 9) targetCount = 9;

    // Get Fixed Tags
    const fixedTags = collectTagInputs('generator');
    const excludedTags = collectTagInputs('excluded');
    
    // Validate
    const scoringFixed = fixedTags.filter(t => t.category !== "Genre" && t.category !== "Setting");
    
    if (scoringFixed.length > targetCount) {
        alert(`You have locked ${scoringFixed.length} scoring elements, but the target Movie Score only allows for ~${targetCount}. Increase the target Movie Score or remove locked elements.`);
        return;
    }

    const generatedBatch = [];
    
    // Generate 10 Output Slots
    for(let i=0; i<10; i++) {
        let bestCandidate = null;
        const MAX_ATTEMPTS = 50;
        
        for(let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const candidate = runGenerationAlgorithm(targetComp, targetCount, fixedTags, excludedTags);
            
            if (!bestCandidate || candidate.stats.avgComp > bestCandidate.stats.avgComp) {
                bestCandidate = candidate;
            }
            
            if (bestCandidate.stats.avgComp >= targetComp && parseFloat(bestCandidate.stats.movieScore) > 0) {
                break;
            }
        }
        
        generatedBatch.push(bestCandidate);
    }
    
    generatedBatch.sort((a, b) => {
        const scoreA = parseFloat(a.stats.movieScore);
        const scoreB = parseFloat(b.stats.movieScore);
        if (scoreA !== scoreB) return scoreB - scoreA;
        return b.stats.avgComp - a.stats.avgComp;
    });

    generatedScriptsCache = generatedBatch;
    renderGeneratedScripts(generatedBatch);
    renderTagUsageSummary();
}

function runGenerationAlgorithm(targetComp, targetCount, fixedTags, excludedTags) {
    const excludedIds = new Set(excludedTags.map(t => t.id));
    
    // 1. Setup Initial Candidate
    let currentTags = [...fixedTags];
    const categoriesPresent = new Set(currentTags.map(t => t.category));
    
    // A. Handle Genres
    const fixedGenres = currentTags.filter(t => t.category === "Genre");
    if (fixedGenres.length === 0) {
        const genre1 = getRandomTagByCategory("Genre", currentTags, excludedIds);
        if (genre1) {
            let partnerId = null;
            if (Math.random() < 0.3) {
                 const partners = getCompatibleGenres(genre1.id, excludedIds);
                 if (partners.length > 0) {
                     partnerId = partners[Math.floor(Math.random() * partners.length)];
                 }
            }
            if (partnerId) {
                genre1.percent = 0.5;
                currentTags.push(genre1);
                currentTags.push({ id: partnerId, percent: 0.5, category: "Genre" });
            } else {
                genre1.percent = 1.0;
                currentTags.push(genre1);
            }
        }
    }

    // B. Handle Mandatory Setting
    if (!categoriesPresent.has("Setting")) {
        const randomSetting = getRandomTagByCategory("Setting", currentTags, excludedIds);
        if(randomSetting) {
            currentTags.push(randomSetting);
            categoriesPresent.add("Setting");
        }
    }

    // C. Fill Mandatory Scoring Categories
    const scoringMandatory = ["Protagonist", "Antagonist", "Finale"];
    scoringMandatory.forEach(cat => {
        if(!categoriesPresent.has(cat) && getScoringElementCount(currentTags) < targetCount) {
            const randomTag = getRandomTagByCategory(cat, currentTags, excludedIds);
            if(randomTag) {
                currentTags.push(randomTag);
                categoriesPresent.add(cat);
            }
        }
    });

    // D. Fill remaining slots
    const fillerCats = ["Supporting Character", "Theme & Event"];
    while(getScoringElementCount(currentTags) < targetCount) {
        const randCat = fillerCats[Math.floor(Math.random() * fillerCats.length)];
        const randomTag = getRandomTagByCategory(randCat, currentTags, excludedIds);
        if(randomTag) currentTags.push(randomTag);
        else break; 
    }
    
    // 2. Optimization Loop
    let bestSet = [...currentTags];
    let bestStats = calculateMatrixScore(bestSet);
    
    const iterations = 200; 
    for(let i=0; i<iterations; i++) {
        let candidate = [...bestSet];
        const fixedIds = new Set(fixedTags.map(t => t.id));
        const mutableIndices = candidate.map((t, idx) => ({t, idx}))
                                        .filter(item => !fixedIds.has(item.t.id) && item.t.category !== 'Genre')
                                        .map(item => item.idx);
        if(mutableIndices.length === 0) break; 
        
        const swapIdx = mutableIndices[Math.floor(Math.random() * mutableIndices.length)];
        const tagToSwap = candidate[swapIdx];
        const newTag = getRandomTagByCategory(tagToSwap.category, candidate, excludedIds); 
        
        if(newTag) {
            candidate[swapIdx] = newTag;
            const newStats = calculateMatrixScore(candidate);
            if(newStats.rawAverage > bestStats.rawAverage) {
                bestSet = candidate;
                bestStats = newStats;
            }
        }
    }
    
    // 3. Calculate Final Stats
    const ngCount = getScoringElementCount(bestSet);
    let tagCap = 6;
    let maxScriptQual = 5;
    
    if(ngCount >= 9) { tagCap = 9; maxScriptQual = 8; }
    else if(ngCount >= 7) { tagCap = 8; maxScriptQual = 7; } 
    else if(ngCount >= 5) { tagCap = 7; maxScriptQual = 6; } 
    else { tagCap = 6; maxScriptQual = 5; }
    
    const bonuses = calculateTotalBonuses(bestSet);
    const MAX_GAME_SCORE = 9.9;
    const rawCom = (bestStats.totalScore + bonuses.com) * MAX_GAME_SCORE;
    const rawArt = (bestStats.totalScore + bonuses.art) * MAX_GAME_SCORE;
    const maxPotential = Math.max(0, Math.max(rawCom, rawArt));

    // Compute per-axis default scores (capped by tagCap)
    const comDefault = Math.min(tagCap, Math.max(0, rawCom));
    const artDefault = Math.min(tagCap, Math.max(0, rawArt));
    
    const finalMovieScore = Math.min(tagCap, maxPotential);

    return {
        tags: bestSet,
        stats: {
            avgComp: bestStats.rawAverage,
            synergySum: bestStats.totalScore,
            maxScriptQuality: maxScriptQual,
            movieScore: finalMovieScore.toFixed(1),
            comDefault: comDefault.toFixed(1),
            artDefault: artDefault.toFixed(1)
        },
        uniqueId: Date.now() + Math.random().toString()
    };
}

function runGenerationAlgorithmWithConstraint(targetComp, targetCount, fixedTags, excludedTags, allowedTags) {
    const excludedIds = new Set(excludedTags.map(t => t.id));
    
    // 1. Setup Initial Candidate
    let currentTags = [...fixedTags];
    const categoriesPresent = new Set(currentTags.map(t => t.category));
    
    // A. Handle Genres
    const fixedGenres = currentTags.filter(t => t.category === "Genre");
    if (fixedGenres.length === 0) {
        const genre1 = getRandomTagByCategory("Genre", currentTags, excludedIds, allowedTags);
        if (genre1) {
            let partnerId = null;
            if (Math.random() < 0.3) {
                 const partners = getCompatibleGenresWithConstraint(genre1.id, excludedIds, allowedTags);
                 if (partners.length > 0) {
                     partnerId = partners[Math.floor(Math.random() * partners.length)];
                 }
            }
            if (partnerId) {
                genre1.percent = 0.5;
                currentTags.push(genre1);
                currentTags.push({ id: partnerId, percent: 0.5, category: "Genre" });
            } else {
                genre1.percent = 1.0;
                currentTags.push(genre1);
            }
        }
    }

    // B. Handle Mandatory Setting
    if (!categoriesPresent.has("Setting")) {
        const randomSetting = getRandomTagByCategory("Setting", currentTags, excludedIds, allowedTags);
        if(randomSetting) {
            currentTags.push(randomSetting);
            categoriesPresent.add("Setting");
        }
    }

    // C. Fill Mandatory Scoring Categories
    const scoringMandatory = ["Protagonist", "Antagonist", "Finale"];
    scoringMandatory.forEach(cat => {
        if(!categoriesPresent.has(cat) && getScoringElementCount(currentTags) < targetCount) {
            const randomTag = getRandomTagByCategory(cat, currentTags, excludedIds, allowedTags);
            if(randomTag) {
                currentTags.push(randomTag);
                categoriesPresent.add(cat);
            }
        }
    });

    // D. Fill remaining slots
    const fillerCats = ["Supporting Character", "Theme & Event"];
    while(getScoringElementCount(currentTags) < targetCount) {
        const randCat = fillerCats[Math.floor(Math.random() * fillerCats.length)];
        const randomTag = getRandomTagByCategory(randCat, currentTags, excludedIds, allowedTags);
        if(randomTag) currentTags.push(randomTag);
        else break; 
    }
    
    // 2. Optimization Loop
    let bestSet = [...currentTags];
    let bestStats = calculateMatrixScore(bestSet);
    
    const iterations = 200; 
    for(let i=0; i<iterations; i++) {
        let candidate = [...bestSet];
        const fixedIds = new Set(fixedTags.map(t => t.id));
        const mutableIndices = candidate.map((t, idx) => ({t, idx}))
                                        .filter(item => !fixedIds.has(item.t.id) && item.t.category !== 'Genre')
                                        .map(item => item.idx);
        if(mutableIndices.length === 0) break; 
        
        const swapIdx = mutableIndices[Math.floor(Math.random() * mutableIndices.length)];
        const tagToSwap = candidate[swapIdx];
        const newTag = getRandomTagByCategory(tagToSwap.category, candidate, excludedIds, allowedTags); 
        
        if(newTag) {
            candidate[swapIdx] = newTag;
            const newStats = calculateMatrixScore(candidate);
            if(newStats.rawAverage > bestStats.rawAverage) {
                bestSet = candidate;
                bestStats = newStats;
            }
        }
    }
    
    // 3. Calculate Final Stats
    const ngCount = getScoringElementCount(bestSet);
    let tagCap = 6;
    let maxScriptQual = 5;
    
    if(ngCount >= 9) { tagCap = 9; maxScriptQual = 8; }
    else if(ngCount >= 7) { tagCap = 8; maxScriptQual = 7; } 
    else if(ngCount >= 5) { tagCap = 7; maxScriptQual = 6; } 
    else { tagCap = 6; maxScriptQual = 5; }
    
    const bonuses = calculateTotalBonuses(bestSet);
    const MAX_GAME_SCORE = 9.9;
    const rawCom = (bestStats.totalScore + bonuses.com) * MAX_GAME_SCORE;
    const rawArt = (bestStats.totalScore + bonuses.art) * MAX_GAME_SCORE;
    const maxPotential = Math.max(0, Math.max(rawCom, rawArt));

    // Compute per-axis default scores (capped by tagCap)
    const comDefault = Math.min(tagCap, Math.max(0, rawCom));
    const artDefault = Math.min(tagCap, Math.max(0, rawArt));
    
    const finalMovieScore = Math.min(tagCap, maxPotential);

    return {
        tags: bestSet,
        stats: {
            avgComp: bestStats.rawAverage,
            synergySum: bestStats.totalScore,
            maxScriptQuality: maxScriptQual,
            movieScore: finalMovieScore.toFixed(1),
            comDefault: comDefault.toFixed(1),
            artDefault: artDefault.toFixed(1)
        },
        uniqueId: Date.now() + Math.random().toString()
    };
}

function getCompatibleGenresWithConstraint(sourceId, excludedIds, allowedTags) {
    let valid = [];
    if (GAME_DATA.genrePairs[sourceId]) {
        valid.push(...Object.keys(GAME_DATA.genrePairs[sourceId]));
    }
    for (const gKey in GAME_DATA.genrePairs) {
        if (GAME_DATA.genrePairs[gKey] && GAME_DATA.genrePairs[gKey][sourceId]) {
            valid.push(gKey);
        }
    }
    const unique = new Set(valid);
    return [...unique].filter(id => !excludedIds.has(id) && allowedTags.has(parseInt(id)));
}

function getCompatibleGenres(sourceId, excludedIds) {
    let valid = [];
    if (GAME_DATA.genrePairs[sourceId]) {
        valid.push(...Object.keys(GAME_DATA.genrePairs[sourceId]));
    }
    for (const gKey in GAME_DATA.genrePairs) {
        if (GAME_DATA.genrePairs[gKey] && GAME_DATA.genrePairs[gKey][sourceId]) {
            valid.push(gKey);
        }
    }
    const unique = new Set(valid);
    return [...unique].filter(id => !excludedIds.has(id));
}

function getScoringElementCount(tags) {
    return tags.filter(t => t.category !== "Genre" && t.category !== "Setting").length;
}

function getRandomTagByCategory(category, currentTags, excludedIds, allowedTagsSet = null) {
    const existingIds = new Set(currentTags.map(t => t.id));
    let allTags = Object.values(GAME_DATA.tags).filter(t => t.category === category);
    
    // If allowedTagsSet is provided (My Scripts), constrain to those tags
    if (allowedTagsSet) {
        allTags = allTags.filter(t => allowedTagsSet.has(t.id));
    }
    
    const available = allTags.filter(t => !existingIds.has(t.id) && !excludedIds.has(t.id));
    
    if(available.length === 0) return null;
    const picked = available[Math.floor(Math.random() * available.length)];
    
    return {
        id: picked.id,
        percent: 1.0, 
        category: category
    };
}

function renderGeneratedScripts(scripts) {
    const container = document.getElementById('generatorResultsList');
    container.innerHTML = '';
    document.getElementById('results-generator').classList.remove('hidden');

    scripts.forEach((script, index) => {
        // false passed here means it's NOT in the pinned section (no editable name)
        const card = createScriptCardHTML(script, false); 
        container.appendChild(card);
    });
}

function createScriptCardHTML(scriptObj, isPinnedSection) {
    const div = document.createElement('div');
    div.className = 'gen-card';
    div.dataset.id = scriptObj.uniqueId;
    
    // Initialize progress if not set
    if (!scriptObj.progress) scriptObj.progress = 'writing';
    const isFilmed = scriptObj.progress === 'filmed';
    
    // Get default per-axis values (prefer comDefault/artDefault, fallback to movieScore)
    const defaultCom = scriptObj.stats?.comDefault ? parseFloat(scriptObj.stats.comDefault) 
                        : (scriptObj.stats?.movieScore ? parseFloat(scriptObj.stats.movieScore) : 6.0);
    const defaultArt = scriptObj.stats?.artDefault ? parseFloat(scriptObj.stats.artDefault) 
                        : (scriptObj.stats?.movieScore ? parseFloat(scriptObj.stats.movieScore) : 6.0);
    const comValue = (scriptObj.adjustedComScore !== undefined && scriptObj.adjustedComScore !== null) 
        ? scriptObj.adjustedComScore 
        : defaultCom;
    const artValue = (scriptObj.adjustedArtScore !== undefined && scriptObj.adjustedArtScore !== null) 
        ? scriptObj.adjustedArtScore 
        : defaultArt;

    
    const compClass = scriptObj.stats.avgComp >= 4.0 ? 'val-high' : (scriptObj.stats.avgComp >= 3.0 ? 'val-mid' : 'val-low');
    
    // Tag Chips Logic
    let tagsHtml = '';
    const fixedInputs = collectTagInputs('generator');
    const fixedIds = new Set(fixedInputs.map(t => t.id));
    const categoryOrder = [
        "Genre", "Setting", "Protagonist", "Antagonist", "Supporting Character", "Theme & Event", "Finale"
    ];
    const sortedTags = [...scriptObj.tags].sort((a, b) => {
        let idxA = categoryOrder.indexOf(a.category);
        let idxB = categoryOrder.indexOf(b.category);
        if (idxA === -1) idxA = 99;
        if (idxB === -1) idxB = 99;
        return idxA - idxB;
    });

    sortedTags.forEach(t => {
        const tagData = GAME_DATA.tags[t.id];
        const tagName = tagData ? tagData.name : t.id; // Safety fallback
        const isFixed = fixedIds.has(t.id);
        const displayCategory = t.category === 'Supporting Character' ? 'Supporting' : t.category;
        const colors = getCategoryColorClass(t.category);
        tagsHtml += `<span class="gen-tag-chip ${isFixed ? 'tag-fixed' : ''}" style="border-color: ${colors.border}; background: ${colors.bg};">${tagName} <small>${displayCategory}</small></span>`;
    });

    // Check if truly pinned to set Icon state
    const isActuallyPinned = pinnedScripts.some(s => s.uniqueId === scriptObj.uniqueId);
    const pinClass = isActuallyPinned ? 'pinned' : '';
    const pinTitle = isActuallyPinned ? 'Unpin' : 'Pin to Save';
    const forwardedPill = (!isPinnedSection && isActuallyPinned) ? '<span class="forwarded-pill">Saved to Scripts</span>' : '';

    // Progress tracker (only in pinned section)
    const progressStates = ['writing', 'producing', 'filmed'];
    const progressEmojis = { writing: '✍️ Writing', producing: '🎬 Producing', filmed: '🎞️ Filmed' };
    const progressTracker = isPinnedSection ? `
        <div class="progress-tracker" onclick="event.stopPropagation()">
            ${progressStates.map(state => `
                <button class="progress-btn ${scriptObj.progress === state ? 'active' : ''}" 
                        onclick="toggleScriptProgress('${scriptObj.uniqueId}', '${state}', event)"
                        title="${state}" style="border:1px solid var(--accent); color: white; border-radius:6px; padding:4px 6px; background:#1a1a1a;">
                    ${progressEmojis[state]}
                </button>
            `).join('')}
        </div>
    ` : '';

    // Editable Name Input (Only if in pinned section)
    const nameInputHtml = isPinnedSection 
        ? `<input type="text" class="script-name-input" value="${scriptObj.name || 'Untitled Script'}" 
           onclick="event.stopPropagation()" onkeyup="updateScriptName('${scriptObj.uniqueId}', this.value)" placeholder="Script Name">`
        : '';

    div.innerHTML = `
        <div class="gen-header ${isFilmed ? 'filmed-header' : ''}" onclick="toggleScriptCard(this)">
            <div class="gen-left-col">
                ${nameInputHtml}


                <div class="gen-info-row">
                    <div class="gen-badge-group">
                        ${progressTracker}
                    </div>
                    <div class="gen-badge-group">
                        <span class="gen-badge-label">Avg Comp</span>
                        <span class="gen-badge-val ${compClass}">${scriptObj.stats.avgComp.toFixed(1)}</span>
                    </div>
                    <div class="gen-badge-group">
                        <span class="gen-badge-label">Movie Score</span>
                        <span class="gen-badge-val val-mid">${scriptObj.stats.movieScore}</span>
                    </div>
                    <div class="gen-badge-group">
                        <span class="gen-badge-label">Script Qual</span>
                        <span class="gen-badge-val val-mid">${scriptObj.stats.maxScriptQuality}</span>
                    </div>
                    ${isPinnedSection ? `
                    <div class="gen-badge-group" onclick="event.stopPropagation()">
                        <span class="gen-badge-label">actual COM</span>
                           <input type="number" class="gen-badge-val val-mid" style="width: 60px; text-align: center; background: #222; border: 1px solid #444; color: #fff; padding: 2px 4px; border-radius: 3px;" 
                               value="${comValue.toFixed(1)}" min="1" max="10" step="0.1"
                               onchange="updateScriptScore('${scriptObj.uniqueId}', 'com', this.value)">
                    </div>
                    <div class="gen-badge-group" onclick="event.stopPropagation()">
                        <span class="gen-badge-label">actual ART</span>
                           <input type="number" class="gen-badge-val val-mid" style="width: 60px; text-align: center; background: #222; border: 1px solid #444; color: #fff; padding: 2px 4px; border-radius: 3px;" 
                               value="${artValue.toFixed(1)}" min="1" max="10" step="0.1"
                               onchange="updateScriptScore('${scriptObj.uniqueId}', 'art', this.value)">
                    </div>
                    ` : ''}

                    ${forwardedPill}
                    ${isFilmed ? '<span class="filmed-indicator">FILMED</span>' : ''}
                </div>
            </div>
            <button class="pin-btn ${pinClass}" title="${pinTitle}" onclick="togglePin('${scriptObj.uniqueId}', event)" style="border:1px solid #666; border-radius:6px; background:#1a1a1a;">
                ${isActuallyPinned ? '★' : '☆'}
            </button>
        </div>
        <div class="gen-details ${isFilmed ? 'hidden' : ''}">
            <div class="gen-tags-grid">
                ${tagsHtml}
            </div>
        </div>
    `;
    
    // If filmed, add class for styling
    if (isFilmed) {
        div.classList.add('filmed-card');
    }
    
    return div;
}

function updateScriptName(uniqueId, newName) {
    const script = pinnedScripts.find(s => s.uniqueId === uniqueId);
    if (script) {
        script.name = newName;
    }
}

function updateScriptScore(uniqueId, scoreType, value) {
    const script = pinnedScripts.find(s => s.uniqueId === uniqueId);
    if (!script) return;
    
    const numValue = parseFloat(value);
    if (isNaN(numValue) || numValue < 1 || numValue > 10) return;
    
    if (scoreType === 'com') {
        script.adjustedComScore = numValue;
    } else if (scoreType === 'art') {
        script.adjustedArtScore = numValue;
    }
    
    // Re-render the saved scripts tab to update distribution
    renderSavedScriptsTab();
}

function toggleScriptProgress(uniqueId, newState, event) {
    event.stopPropagation();
    const script = pinnedScripts.find(s => s.uniqueId === uniqueId);
    if (script) {
        script.progress = newState;
        renderSavedScriptsTab();
    }
}

function toggleScriptCard(headerEl) {
    const details = headerEl.nextElementSibling;
    details.classList.toggle('hidden');
}

function togglePin(uniqueId, event) {
    event.stopPropagation(); 
    
    // Using string comparison to ensure type safety
    const existingIndex = pinnedScripts.findIndex(s => String(s.uniqueId) === String(uniqueId));
    
    if(existingIndex > -1) {
        // UNPIN: Remove from list
        pinnedScripts.splice(existingIndex, 1);
    } else {
        // PIN: Add to list
        const script = generatedScriptsCache.find(s => String(s.uniqueId) === String(uniqueId));
        if(script) {
            // DEEP COPY to ensure no reference issues with the generator cache
            const newPinned = JSON.parse(JSON.stringify(script));
            
            // Set default name if missing
            if(!newPinned.name) newPinned.name = "Untitled Script";
            
            pinnedScripts.push(newPinned);
            switchTab('scripts');
        }
    }
    
    // Refresh both views
    renderPinnedScripts();
    renderSavedScriptsTab();
    renderGeneratedScripts(generatedScriptsCache);
    renderMyScriptsResults();
    renderTagUsageSummary();
    renderGenerateUnused();
}

function renderPinnedScripts() {
    const container = document.getElementById('pinnedResultsList');
    const wrapper = document.getElementById('pinned-scripts-container');
    
    // Always show the container so Save/Load buttons are accessible
    if(wrapper) wrapper.classList.remove('hidden');
    if(!container) return;

    container.innerHTML = '';
    
    // Show placeholder instead of hiding
    if(pinnedScripts.length === 0) {
        container.innerHTML = '<div style="color:var(--text-muted); font-style:italic; font-size:0.9rem; padding:10px 0;">No pinned scripts yet.</div>';
        return;
    }
    
    pinnedScripts.forEach(script => {
        const card = createScriptCardHTML(script, true);
        container.appendChild(card);
    });
}

function renderSavedScriptsTab() {
    const list = document.getElementById('savedScriptsList');
    if(!list) return;

    list.innerHTML = '';
    if(pinnedScripts.length === 0) {
        list.innerHTML = '<div style="color:var(--text-muted); font-style:italic; font-size:0.95rem;">No saved scripts yet. Pin a result in Generate to add it here.</div>';
        return;
    }

    pinnedScripts.forEach(script => {
        const card = createScriptCardHTML(script, true);
        const details = card.querySelector('.gen-details');

        if(!details) {
            list.appendChild(card);
            return;
        }

        // Only show insights if progress is 'producing'
        if(script.progress === 'producing') {
            const insights = computeAdvertiserInsightsForScript(script);

            // Inline compact release indicator in header (no new row)
            const headerInfo = card.querySelector('.gen-info-row');
            if (headerInfo && insights.campaign) {
                const total = insights.campaign.total || 10;
                const baseWidth = 36; // total pixel width for the bar
                const wPre = Math.max(2, Math.round(baseWidth * (insights.campaign.pre / total)));
                const wRel = Math.max(2, Math.round(baseWidth * (insights.campaign.release / total)));
                const wPost = Math.max(2, Math.round(baseWidth * (insights.campaign.post / total)));
                const releaseMini = document.createElement('div');
                releaseMini.className = 'gen-badge-group';
                releaseMini.title = `Campaign: Pre ${insights.campaign.pre}w, Release ${insights.campaign.release}w, Post ${insights.campaign.post}w`;
                releaseMini.innerHTML = `
                    <span class="gen-badge-label">Release</span>
                    <span style="display:inline-block;height:8px;width:${wPre}px;border-radius:2px;background:#888;margin-left:6px"></span>
                    <span style="display:inline-block;height:8px;width:${wRel}px;border-radius:2px;background:#d4af37;margin-left:4px"></span>
                    <span style="display:inline-block;height:8px;width:${wPost}px;border-radius:2px;background:#6aa9ff;margin-left:4px"></span>
                `;
                headerInfo.appendChild(releaseMini);
            }
            const insightBlock = document.createElement('div');
            insightBlock.style.cssText = 'margin-top:15px; padding-top:12px; border-top:1px solid #333; display:grid; gap:12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));';

            // Audience
            const audienceDiv = document.createElement('div');
            audienceDiv.innerHTML = '<h4 style="margin:0 0 6px 0; color:#fff; font-size:0.9rem;">Target Audience</h4>';
            if(insights.audiences.length === 0) {
                audienceDiv.innerHTML += '<div style="color:#666; font-style:italic;">No audience found.</div>';
            } else {
                const wrap = document.createElement('div');
                wrap.className = 'audience-legend';
                wrap.style.marginBottom = '6px';
                insights.audiences.forEach(a => {
                    const pill = document.createElement('div');
                    pill.className = `audience-pill ${a.tier}`;
                    pill.innerText = a.name;
                    wrap.appendChild(pill);
                });
                audienceDiv.appendChild(wrap);
                const lean = document.createElement('div');
                lean.style.color = '#aaa';
                lean.style.fontSize = '0.85rem';
                lean.innerText = `Lean: ${insights.lean}`;
                audienceDiv.appendChild(lean);
            }
            insightBlock.appendChild(audienceDiv);

            // Advertisers
            const advDiv = document.createElement('div');
            advDiv.innerHTML = '<h4 style="margin:0 0 6px 0; color:#fff; font-size:0.9rem;">Recommended Advertisers</h4>';
            if(insights.advertisers.length === 0) {
                advDiv.innerHTML += '<div style="color:#666; font-style:italic;">No matches.</div>';
            } else {
                insights.advertisers.slice(0,4).forEach(ad => {
                    const row = document.createElement('div');
                    row.className = 'advertiser-row';
                    row.innerHTML = `<span class="advertiser-name">${ad.name}</span><span class="advertiser-type">${ad.type}</span>`;
                    advDiv.appendChild(row);
                });
            }
            insightBlock.appendChild(advDiv);

            // Holiday
            const holDiv = document.createElement('div');
            holDiv.innerHTML = '<h4 style="margin:0 0 6px 0; color:#fff; font-size:0.9rem;">Holiday Release</h4>';
            if(insights.holiday) {
                holDiv.innerHTML += `<div class="holiday-row best" style="margin:0;">`+
                    `<div class="hol-left"><span class="hol-name">${insights.holiday.name}</span>`+
                    `<span class="hol-target">${insights.holiday.context}</span></div>`+
                    `</div>`;
            } else {
                holDiv.innerHTML += '<div style="color:#666; font-style:italic;">No beneficial holiday found.</div>';
            }
            insightBlock.appendChild(holDiv);

            // Distribution
            const distDiv = document.createElement('div');
            distDiv.innerHTML = '<h4 style="margin:0 0 6px 0; color:#fff; font-size:0.9rem;">Distribution Snapshot</h4>';
            const distRow = document.createElement('div');
            distRow.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px;';
            insights.distribution.forEach((val, idx) => {
                const chip = document.createElement('div');
                chip.className = 'audience-pill';
                chip.style.padding = '6px 10px';
                chip.innerText = `W${idx+1}: ${val.toLocaleString()}`;
                distRow.appendChild(chip);
            });
            distDiv.appendChild(distRow);
            insightBlock.appendChild(distDiv);

            details.appendChild(insightBlock);
        }

        list.appendChild(card);
    });

    renderTagUsageSummary();
}

function computeAdvertiserInsightsForScript(script) {
    const tagInputs = script.tags || [];
    
    // Use adjusted scores if they exist, otherwise fall back to per-axis defaults
    const defaultCom = script.stats?.comDefault ? parseFloat(script.stats.comDefault) 
                      : (script.stats?.movieScore ? parseFloat(script.stats.movieScore) : 6);
    const defaultArt = script.stats?.artDefault ? parseFloat(script.stats.artDefault) 
                      : (script.stats?.movieScore ? parseFloat(script.stats.movieScore) : 6);
    const inputCom = (script.adjustedComScore !== undefined && script.adjustedComScore !== null) ? script.adjustedComScore : defaultCom;
    const inputArt = (script.adjustedArtScore !== undefined && script.adjustedArtScore !== null) ? script.adjustedArtScore : defaultArt;

    let tagAffinity = { "YM": 0, "YF": 0, "TM": 0, "TF": 0, "AM": 0, "AF": 0 };
    tagInputs.forEach(item => {
        const tagData = GAME_DATA.tags[item.id];
        if(!tagData) return;
        const multiplier = item.percent || 1.0;
        for(let demo in tagAffinity) {
            if(tagData.weights && tagData.weights[demo]) {
                tagAffinity[demo] += (tagData.weights[demo] * multiplier);
            }
        }
    });

    let minVal = Number.MAX_VALUE;
    for (let demo in tagAffinity) {
        if (tagAffinity[demo] < minVal) minVal = tagAffinity[demo];
    }
    if (minVal < 1.0) {
        const liftAmount = 1.0 - minVal;
        for (let demo in tagAffinity) {
            tagAffinity[demo] += liftAmount;
        }
    }

    let totalSum = 0;
    for (let demo in tagAffinity) totalSum += tagAffinity[demo];
    const RELEASE_MAGIC_NUMBER = 3.0;
    let baselineScores = {};
    for(let demo in tagAffinity) {
        if (totalSum === 0) baselineScores[demo] = 0; 
        else {
            let normalized = (tagAffinity[demo] / totalSum) * RELEASE_MAGIC_NUMBER;
            baselineScores[demo] = Math.min(1.0, Math.max(0, normalized));
        }
    }

    const normalizedArt = inputArt / 10.0;
    const normalizedCom = inputCom / 10.0;
    let demoGrades = [];
    for(let demo in GAME_DATA.demographics) {
        const d = GAME_DATA.demographics[demo];
        const dropRate = baselineScores[demo]; 

        const skew = normalizedArt - normalizedCom;
        let satArt, satBase, satCom;
        if (skew > 0) { 
            satArt = 1.0; satBase = 1.0 - skew; satCom = 1.0 - skew;
        } else {
            satCom = 1.0; satBase = 1.0 - Math.abs(skew); satArt = 1.0 - Math.abs(skew);
        }

        const totalW = d.baseW + d.artW + d.comW;
        const satisfaction = ( (satBase * d.baseW) + (satArt * d.artW) + (satCom * d.comW) ) / totalW;
        const qw = GAME_DATA.constants.KINOMARK.scoreWeights;
        const quality = (dropRate * qw[0]) + (normalizedCom * qw[1]) + (normalizedArt * qw[2]);
        const aw = GAME_DATA.constants.KINOMARK.audienceWeight;
        let finalScore = (satisfaction * aw) + (quality * (1 - aw));
        if (dropRate <= 0.1) finalScore = 0;

        demoGrades.push({ id: demo, name: d.name, score: dropRate, utility: finalScore });
    }

    const THRESHOLD_GOOD = 0.67;
    const THRESHOLD_BAD = 0.33; 
    const audiences = demoGrades.filter(d => d.score > THRESHOLD_BAD)
        .sort((a,b)=>b.score-a.score)
        .map(d => ({ name: d.name, tier: d.score >= THRESHOLD_GOOD ? 'pill-best' : 'pill-moderate' }));

    const validTargetIds = demoGrades.filter(d=>d.score>THRESHOLD_BAD).map(d=>d.id);
    const highInterestIds = demoGrades.filter(d => d.score >= THRESHOLD_GOOD).map(d => d.id);
    const moderateInterestIds = demoGrades.filter(d => d.score > THRESHOLD_BAD && d.score < THRESHOLD_GOOD).map(d => d.id);

    let movieLean = 0; 
    let leanText = "Balanced";
    if (inputArt > inputCom + 0.1) { movieLean = 1; leanText = "Artistic"; } 
    else if (inputCom > inputArt + 0.1) { movieLean = 2; leanText = "Commercial"; }

    let advertisers = [];
    if (validTargetIds.length > 0) {
        advertisers = GAME_DATA.adAgents.filter(agent => agent.targets.some(t => validTargetIds.includes(t)))
            .map(agent => {
                let score = 0;
                validTargetIds.forEach(targetId => { if (agent.targets.includes(targetId)) score += 5; });
                if(agent.type !== 0 && agent.type !== movieLean) score -= 10;
                score += agent.level;
                return { ...agent, score };
            })
            .filter(a => a.score > 0)
            .sort((a,b)=> b.score - a.score || b.level - a.level || a.name.localeCompare(b.name))
            .slice(0,4)
            .map(a => ({ name: a.name, type: a.type === 0 ? 'Univ.' : (a.type === 1 ? 'Art' : 'Com') }));
    }

    let holiday = null;
    if (validTargetIds.length > 0) {
        let primaryTargets = highInterestIds.length ? highInterestIds : moderateInterestIds;
        const ranked = GAME_DATA.holidays.map(h => {
            let totalScore = 0; let contextText = '';
            primaryTargets.forEach(id => {
                const bonus = h.bonuses[id] || 0;
                if (bonus > 0) {
                    totalScore += bonus;
                    contextText += `${GAME_DATA.demographics[id].name} +${bonus}%  `;
                }
            });
            return { name: h.name, totalScore, contextText: contextText.trim() };
        }).filter(h => h.totalScore > 0).sort((a,b)=>b.totalScore-a.totalScore);
        if(ranked.length > 0) holiday = { name: ranked[0].name, context: ranked[0].contextText || 'Bonus fit' };
    }

    // Recommended advertising duration (mirror analyzeMovie logic, compact)
    let preDuration = 6;
    let releaseDuration = 4;
    let postDuration = 0;
    let totalWeeks = 10;
    if (inputCom >= 9.0) {
        postDuration = 4;
        totalWeeks = 14;
    }

    const distribution = computeDistributionSnapshot(inputCom);

    return { audiences, lean: leanText, advertisers, holiday, distribution, 
             campaign: { pre: preDuration, release: releaseDuration, post: postDuration, total: totalWeeks } };
}

function computeDistributionSnapshot(comScore) {
    const BASE = 1000; const W1_MULT = 2; const W2_MULT = 1; const DECAY = 0.8;
    const availableScreenings = 0;
    const rawW1 = (comScore * W1_MULT * BASE) - availableScreenings;
    const rawW2 = (comScore * W2_MULT * BASE) - availableScreenings;
    const w1 = Math.max(0.0, rawW1);
    const w2 = Math.max(0.0, rawW2);
    let calcValues = [w1, w2];
    let currentDecayBase = w2;
    for (let i = 2; i < 8; i++) { currentDecayBase *= DECAY; calcValues.push(currentDecayBase); }
    return calcValues.map((val, index) => index < 4 ? Math.ceil(val) : Math.floor(val));
}

/* =========================================================================
   SAVE / LOAD SYSTEM
   ========================================================================= */

function savePinnedScripts() {
    if (pinnedScripts.length === 0) {
        alert("No pinned scripts to save.");
        return;
    }
    
    try {
        const dataToSave = JSON.parse(JSON.stringify(pinnedScripts));
        const dataStr = JSON.stringify(dataToSave, null, 2);
        const blob = new Blob([dataStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        
        const exportName = `hollywood_animal_scripts_${new Date().toISOString().slice(0,10)}.json`;
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", url);
        downloadAnchorNode.setAttribute("download", exportName);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
        URL.revokeObjectURL(url);
    } catch(e) {
        console.error("Save failed:", e);
        alert("Failed to save scripts. See console for details.");
    }
}

function triggerLoadScripts() {
    const input = document.getElementById('loadScriptsInput');
    if(input) {
        input.value = ''; // Reset to allow re-loading same file
        input.click();
    } else {
        console.error("File input #loadScriptsInput not found in DOM.");
    }
}

function handleFileLoad(input) {
    const file = input.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const loaded = JSON.parse(e.target.result);
            if(Array.isArray(loaded)) {
                let added = 0;
                // Create a Set of existing IDs to prevent duplicates
                const currentIds = new Set(pinnedScripts.map(s => String(s.uniqueId)));
                
                loaded.forEach(script => {
                    // Basic validation
                    if(script.tags && script.uniqueId) {
                        const sId = String(script.uniqueId);
                        if(!currentIds.has(sId)) {
                            pinnedScripts.push(script);
                            currentIds.add(sId);
                            added++;
                        }
                    }
                });
                
                if(added > 0) {
                    renderPinnedScripts();
                    renderSavedScriptsTab();
                    renderTagUsageSummary();
                    alert(`Loaded ${added} scripts.`);
                } else {
                    alert("No new unique scripts found in file.");
                }
            } else {
                alert("Invalid file format: JSON is not an array.");
            }
        } catch(err) {
            console.error(err);
            alert("Error parsing JSON file.");
        }
    };
    reader.readAsText(file);
}

function transferScriptToAdvertisers(uniqueId) {
    let script = pinnedScripts.find(s => s.uniqueId === uniqueId);
    if(!script) script = generatedScriptsCache.find(s => s.uniqueId === uniqueId);
    
    if(!script) return;
    
    switchTab('advertisers');
    initializeSelectors('advertisers'); 
    
    script.tags.forEach(t => {
        const category = t.category;
        const containerId = `inputs-${category.replace(/\s/g, '-')}-advertisers`;
        const container = document.getElementById(containerId);
        if (!container) return;
        
        const existingSelects = container.querySelectorAll('select');
        let placed = false;
        for (let sel of existingSelects) {
            if (sel.value === "") {
                sel.value = t.id;
                placed = true;
                break;
            }
        }
        if (!placed) {
            addDropdown(category, t.id, 'advertisers');
        }
    });
    
    const genres = script.tags.filter(t => t.category === "Genre");
    if(genres.length > 1) {
        updateGenreControls('advertisers');
    }
    
    analyzeMovie();
}


/* =========================================================================
   ANALYSIS / ADVERTISERS / DISTRIBUTION LOGIC
   ========================================================================= */

function analyzeMovie() {
    const tagInputs = collectTagInputs('advertisers');
    if(tagInputs.length === 0) {
        alert("Please select at least one tag.");
        return;
    }

    const inputCom = parseFloat(document.getElementById('comScoreInput').value) || 0;
    const inputArt = parseFloat(document.getElementById('artScoreInput').value) || 0;

    let tagAffinity = { "YM": 0, "YF": 0, "TM": 0, "TF": 0, "AM": 0, "AF": 0 };
    tagInputs.forEach(item => {
        const tagData = GAME_DATA.tags[item.id];
        if(!tagData) return;
        const multiplier = item.percent;
        for(let demo in tagAffinity) {
            if(tagData.weights[demo]) {
                tagAffinity[demo] += (tagData.weights[demo] * multiplier);
            }
        }
    });

    let minVal = Number.MAX_VALUE;
    for (let demo in tagAffinity) {
        if (tagAffinity[demo] < minVal) minVal = tagAffinity[demo];
    }
    if (minVal < 1.0) {
        const liftAmount = 1.0 - minVal;
        for (let demo in tagAffinity) {
            tagAffinity[demo] += liftAmount;
        }
    }

    let totalSum = 0;
    for (let demo in tagAffinity) totalSum += tagAffinity[demo];
    const RELEASE_MAGIC_NUMBER = 3.0;
    let baselineScores = {};
    for(let demo in tagAffinity) {
        if (totalSum === 0) {
            baselineScores[demo] = 0; 
        } else {
            let normalized = (tagAffinity[demo] / totalSum) * RELEASE_MAGIC_NUMBER;
            baselineScores[demo] = Math.min(1.0, Math.max(0, normalized));
        }
    }

    const normalizedArt = inputArt / 10.0;
    const normalizedCom = inputCom / 10.0;
    let demoGrades = [];
    
    for(let demo in GAME_DATA.demographics) {
        const d = GAME_DATA.demographics[demo];
        const dropRate = baselineScores[demo]; 

        const skew = normalizedArt - normalizedCom;
        let satArt, satBase, satCom;
        if (skew > 0) { 
            satArt = 1.0;
            satBase = 1.0 - skew;
            satCom = 1.0 - skew;
        } else {
            satCom = 1.0;
            satBase = 1.0 - Math.abs(skew);
            satArt = 1.0 - Math.abs(skew);
        }

        const totalW = d.baseW + d.artW + d.comW;
        const satisfaction = ( (satBase * d.baseW) + (satArt * d.artW) + (satCom * d.comW) ) / totalW;
        const qw = GAME_DATA.constants.KINOMARK.scoreWeights;
        const quality = (dropRate * qw[0]) + (normalizedCom * qw[1]) + (normalizedArt * qw[2]);
        const aw = GAME_DATA.constants.KINOMARK.audienceWeight;
        let finalScore = (satisfaction * aw) + (quality * (1 - aw));
        
        if (dropRate <= 0.1) finalScore = 0;

        demoGrades.push({
            id: demo,
            name: d.name,
            score: dropRate, 
            utility: finalScore 
        });
    }

    const THRESHOLD_GOOD = 0.67;
    const THRESHOLD_BAD = 0.33; 

    const targetAudiences = demoGrades.filter(d => d.score > THRESHOLD_BAD);
    const highInterestIds = demoGrades.filter(d => d.score >= THRESHOLD_GOOD).map(d => d.id);
    const moderateInterestIds = demoGrades.filter(d => d.score > THRESHOLD_BAD && d.score < THRESHOLD_GOOD).map(d => d.id);

    document.getElementById('results-advertisers').classList.remove('hidden');
    const audienceContainer = document.getElementById('targetAudienceDisplay');
    audienceContainer.innerHTML = '';
    
    if (targetAudiences.length > 0) {
        targetAudiences.sort((a, b) => b.score - a.score);
        targetAudiences.forEach(d => {
            const chip = document.createElement('div');
            let tierClass = "pill-moderate";
            if(d.score >= THRESHOLD_GOOD) {
                tierClass = "pill-best";
            }
            chip.className = `audience-pill ${tierClass}`;
            chip.innerHTML = `${d.name}`;
            audienceContainer.appendChild(chip);
        });
    } else {
        audienceContainer.innerHTML = `
            <div style="color: #666; font-style: italic; font-size: 0.95rem;">
                No audience fits the criteria.
            </div>
        `;
    }

    const validTargetIds = targetAudiences.map(t => t.id);
    let movieLean = 0; 
    let leanText = "Balanced";
    if (inputArt > inputCom + 0.1) { movieLean = 1; leanText = "Artistic"; } 
    else if (inputCom > inputArt + 0.1) { movieLean = 2; leanText = "Commercial"; }

    let validAgents = [];
    if (validTargetIds.length > 0) {
        validAgents = GAME_DATA.adAgents.filter(agent => {
            return agent.targets.some(t => validTargetIds.includes(t));
        }).map(agent => {
            let score = 0;
            validTargetIds.forEach(targetId => {
                if (agent.targets.includes(targetId)) {
                    score += 5; 
                }
            });
            if(agent.type !== 0 && agent.type !== movieLean) score -= 10;
            score += agent.level;
            return { ...agent, score };
        });
        validAgents = validAgents.filter(a => a.score > 0);
        validAgents.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            if (b.level !== a.level) return b.level - a.level;
            return a.name.localeCompare(b.name);
        });
    }

    const agentContainer = document.getElementById('adAgentDisplay');
    const leanDisplay = document.getElementById('movieLeanDisplay');
    leanDisplay.innerHTML = `<span style="color: ${movieLean === 1 ? '#a0a0ff' : (movieLean === 2 ? '#d4af37' : '#fff')}">${leanText}</span>`;

    if (validTargetIds.length === 0) {
        agentContainer.innerHTML = `<div style="color:#666; font-style:italic; padding:10px 0;">Identify a target audience first.</div>`;
    } else if (validAgents.length === 0) {
        agentContainer.innerHTML = `<div style="color:#d4af37; padding:10px 0;">No specific advertisers found.</div>`;
    } else {
        const agentHtml = validAgents.slice(0, 4).map(a => {
            let typeLabel = a.type === 0 ? "Univ." : (a.type === 1 ? "Art" : "Com");
            return `
            <div class="advertiser-row">
                <span class="advertiser-name">${a.name}</span>
                <span class="advertiser-type">${typeLabel}</span>
            </div>`;
        }).join('');
        agentContainer.innerHTML = agentHtml;
    }

    // --- HOLIDAY LOGIC ---
    const holidayContainer = document.getElementById('holidayDisplay');
    holidayContainer.innerHTML = '';

    if (validTargetIds.length === 0) {
        holidayContainer.innerHTML = `<div style="color:#666; font-style:italic;">Identify target audience first.</div>`;
    } else {
        let primaryTargets = highInterestIds;
        if (primaryTargets.length === 0) {
            primaryTargets = moderateInterestIds;
        }

        const rankedHolidays = GAME_DATA.holidays.map(h => {
            let totalScore = 0;
            let parts = [];
            primaryTargets.forEach(id => {
                const bonus = h.bonuses[id] || 0;
                if (bonus > 0) {
                    totalScore += bonus;
                    parts.push({
                        val: bonus,
                        text: `${bonus}% Bonus Towards ${GAME_DATA.demographics[id].name}`
                    });
                }
            });
            parts.sort((a, b) => b.val - a.val);
            const contextText = parts.length > 0 ? parts.map(p => p.text).join(', ') : "No significant bonus.";
            return {
                name: h.name,
                totalScore: totalScore,
                contextText: contextText
            };
        });

        const viableHolidays = rankedHolidays.filter(h => h.totalScore > 0).sort((a, b) => b.totalScore - a.totalScore);

        if (viableHolidays.length === 0) {
            holidayContainer.innerHTML = `<div class="holiday-row-empty"><span>No beneficial holidays found for your primary audience.</span></div>`;
        } else {
            const best = viableHolidays[0];
            const bestHeader = document.createElement('div');
            bestHeader.className = 'holiday-section-label';
            bestHeader.innerText = "Best Option";
            holidayContainer.appendChild(bestHeader);

            const bestRow = document.createElement('div');
            bestRow.className = 'holiday-row best';
            bestRow.innerHTML = `
                <div class="hol-left">
                    <span class="hol-name">${best.name}</span>
                    <span class="hol-target">${best.contextText}</span>
                </div>
            `;
            holidayContainer.appendChild(bestRow);

            const alternatives = viableHolidays.slice(1, 4); 
            if(alternatives.length > 0) {
                const altHeader = document.createElement('div');
                altHeader.className = 'holiday-section-label';
                altHeader.innerText = "Alternatives";
                altHeader.style.marginTop = "20px";
                holidayContainer.appendChild(altHeader);

                alternatives.forEach(alt => {
                    const row = document.createElement('div');
                    row.className = 'holiday-row';
                    row.innerHTML = `
                        <div class="hol-left">
                            <span class="hol-name">${alt.name}</span>
                            <span class="hol-target">${alt.contextText}</span>
                        </div>
                    `;
                    holidayContainer.appendChild(row);
                });
            }
        }
    }

    let preDuration = 6;
    let releaseDuration = 4;
    let postDuration = 0;
    let totalWeeks = 10;
    if (inputCom >= 9.0) {
        postDuration = 4;
        totalWeeks = 14;
    }

    document.getElementById('campaignStrategyDisplay').innerHTML = `
        <div class="strategy-row">
            <div class="campaign-block pre">
                <span class="camp-title">Pre-Release</span>
                <span class="camp-value">${preDuration} wks</span>
            </div>
            
            <div class="campaign-block release">
                <span class="camp-title">Release</span>
                <span class="camp-value">${releaseDuration} wks</span>
            </div>

            <div class="campaign-block post" style="opacity: ${postDuration > 0 ? 1 : 0.3}">
                <span class="camp-title">Post-Release</span>
                <span class="camp-value">${postDuration} wks</span>
            </div>
        </div>

        <div class="total-duration-footer">
            Total Duration: <strong style="color:#fff;">${totalWeeks} Weeks</strong>
        </div>
    `;

    // --- DYNAMICALLY MOVE DISTRIBUTION CALCULATOR TO RESULTS ---
    const distCard = document.getElementById('dist-wrapper');
    const resultsContainer = document.getElementById('results-advertisers');
    
    if(distCard && resultsContainer) {
        resultsContainer.appendChild(distCard);
        distCard.style.marginTop = "0"; 
    }

    document.getElementById('results-advertisers').classList.remove('hidden');
    document.getElementById('results-advertisers').scrollIntoView({ behavior: 'smooth' });
}

// --- NEW DISTRIBUTION LOGIC (Setup and Update) ---

function setupDistributionLogic() {
    const comInput = document.getElementById('comScoreInput');
    const comSlider = document.getElementById('comScoreSlider');
    const ownedInput = document.getElementById('ownedScreeningsInput');
    const scoreDisplay = document.getElementById('dist-com-score-display');

    function update() {
        const score = parseFloat(comInput.value) || 0;
        const owned = parseInt(ownedInput.value) || 0;
        
        // Update the display text in the card (if present)
        if(scoreDisplay) scoreDisplay.innerText = score.toFixed(1);
        
        // Update grid
        updateDistributionGrid(score, owned);
    }

    // Attach listeners
    if(comInput) comInput.addEventListener('input', update);
    if(comSlider) comSlider.addEventListener('input', update);
    if(ownedInput) ownedInput.addEventListener('input', update);

    // Initial run
    update();
}

function updateDistributionGrid(commercialScore, availableScreenings) {
    const BASE = 1000;
    const W1_MULT = 2;
    const W2_MULT = 1;
    const DECAY = 0.8;

    const rawW1 = (commercialScore * W1_MULT * BASE) - availableScreenings;
    const w1 = Math.max(0.0, rawW1);

    const rawW2 = (commercialScore * W2_MULT * BASE) - availableScreenings;
    const w2 = Math.max(0.0, rawW2);

    let calcValues = [w1, w2];
    let currentDecayBase = w2;

    for (let i = 2; i < 8; i++) {
        currentDecayBase *= DECAY;
        calcValues.push(currentDecayBase);
    }

    const finalResults = calcValues.map((val, index) => {
        return index < 4 ? Math.ceil(val) : Math.floor(val);
    });

    const grid = document.getElementById('dist-results-grid');
    if(!grid) return;
    
    grid.innerHTML = '';
    finalResults.forEach((val, index) => {
        const weekNum = index + 1;
        const box = document.createElement('div');
        box.className = 'week-box';
        // Highlight active weeks
        if (val > 0) box.style.borderColor = 'rgba(212, 175, 55, 0.3)';
        
        box.innerHTML = `
            <span class="week-label">Week ${weekNum}</span>
            <span class="week-val ${val > 0 ? 'active' : ''}">${val.toLocaleString()}</span>
        `;
        grid.appendChild(box);
    });
}

// --- SYNERGY LOGIC (Unchanged, just kept for context) ---

function calculateSynergy() {
    const selectedTags = collectTagInputs('synergy');
    if (selectedTags.length === 0) {
        alert("Please select at least one tag.");
        return;
    }
    const matrixResult = calculateMatrixScore(selectedTags);
    const bonuses = calculateTotalBonuses(selectedTags);
    renderSynergyResults(matrixResult, bonuses, selectedTags);
}

function calculateMatrixScore(tags) {
    let totalScore = 0;
    let spoilers = [];
    let rawSum = 0;
    let pairCount = 0;
    for (let i = 0; i < tags.length; i++) {
        for (let j = i + 1; j < tags.length; j++) {
            let tA = tags[i];
            let tB = tags[j];
            let rawVal = 3.0;
            if (GAME_DATA.compatibility[tA.id] && GAME_DATA.compatibility[tA.id][tB.id]) {
                rawVal = parseFloat(GAME_DATA.compatibility[tA.id][tB.id]);
            } else if (GAME_DATA.compatibility[tB.id] && GAME_DATA.compatibility[tB.id][tA.id]) {
                rawVal = parseFloat(GAME_DATA.compatibility[tB.id][tA.id]);
            }
            rawSum += rawVal;
            pairCount++;
        }
    }
    let rawAverage = pairCount > 0 ? (rawSum / pairCount) : 3.0; 
    tags.forEach(tagA => {
        let rowSum = 0;
        let rowWeight = 0;
        let worstVal = 6.0; 
        let worstPartner = "";
        tags.forEach(tagB => {
            if (tagA.id === tagB.id) return;
            let rawVal = 3.0;
            if (GAME_DATA.compatibility[tagA.id] && GAME_DATA.compatibility[tagA.id][tagB.id]) {
                rawVal = parseFloat(GAME_DATA.compatibility[tagA.id][tagB.id]);
            } else if (GAME_DATA.compatibility[tagB.id] && GAME_DATA.compatibility[tagB.id][tagA.id]) {
                rawVal = parseFloat(GAME_DATA.compatibility[tagB.id][tagA.id]);
            }
            let score = (rawVal - 3.0) / 2.0;
            let weight = 1.0;
            if (score < 0) {
                if (tagB.category === "Genre") {
                    score *= 20.0 * tagB.percent;
                    weight = 20.0 * tagB.percent;
                } else if (tagB.category === "Setting") {
                    score *= 5.0;
                    weight = 5.0;
                } else {
                    score *= 3.0;
                    weight = 3.0;
                }
            } else {
                if (tagB.category === "Genre") {
                    score *= tagB.percent;
                    weight = tagB.percent;
                }
            }
            rowSum += score;
            rowWeight += weight;
            if (rawVal < worstVal) {
                worstVal = rawVal;
                worstPartner = tagB.id;
            }
        });
        let rowAverage = 0;
        if (rowWeight > 0) rowAverage = rowSum / rowWeight;
        let transformedWorst = (worstVal - 3.0) / 2.0;
        let finalRowScore = rowAverage;
        if (worstVal <= 1.0) {
            let partnerName = worstPartner && GAME_DATA.tags[worstPartner] ? GAME_DATA.tags[worstPartner].name : "another selected tag";
            spoilers.push(`${GAME_DATA.tags[tagA.id].name} conflicts with ${partnerName}`);
            finalRowScore = -1.0; 
        } else if (transformedWorst < rowAverage) {
             finalRowScore = transformedWorst;
        }
        totalScore += finalRowScore * tagA.percent;
    });
    if (totalScore >= 0) totalScore *= 0.9;
    else totalScore *= 1.25;
    return { totalScore, spoilers, rawAverage };
}

function calculateTotalBonuses(tags) {
    let totalArt = 0;
    let totalCom = 0;
    const genrePair = calculateGenrePairScore(tags);
    if (genrePair) {
        totalArt += genrePair.art;
        totalCom += genrePair.com;
    } else {
        const genres = tags.filter(t => t.category === "Genre").sort((a, b) => b.percent - a.percent);
        if (genres.length > 0) {
            const topGenre = GAME_DATA.tags[genres[0].id];
            if (topGenre) {
                totalArt += topGenre.art;
                totalCom += topGenre.com;
            }
        }
    }
    tags.forEach(tag => {
        if (tag.category !== "Genre") {
            const data = GAME_DATA.tags[tag.id];
            if (data) {
                totalArt += data.art;
                totalCom += data.com;
            }
        }
    });
    return { art: totalArt, com: totalCom };
}

function calculateGenrePairScore(tags) {
    const genres = tags.filter(t => t.category === "Genre").sort((a, b) => b.percent - a.percent);
    if (genres.length < 2) return null;
    const g1 = genres[0];
    const g2 = genres[1];
    if ((g1.percent + g2.percent < 0.7) || (g2.percent < 0.35)) {
        return null;
    }
    let pairData = null;
    if (GAME_DATA.genrePairs[g1.id] && GAME_DATA.genrePairs[g1.id][g2.id]) {
        pairData = GAME_DATA.genrePairs[g1.id][g2.id];
    } else if (GAME_DATA.genrePairs[g2.id] && GAME_DATA.genrePairs[g2.id][g1.id]) {
        pairData = GAME_DATA.genrePairs[g2.id][g1.id];
    }
    if (!pairData) return null;
    return {
        com: parseFloat(pairData.Item1),
        art: parseFloat(pairData.Item2),
        names: `${GAME_DATA.tags[g1.id].name} + ${GAME_DATA.tags[g2.id].name}`
    };
}

function formatScore(num) {
    if (Math.abs(num) < 0.005) return "0";
    return (num > 0 ? "+" : "") + num.toFixed(2);
}

function formatSimpleScore(num) {
    if (Math.abs(num) < 0.005) return "0";
    return (num > 0 ? "+" : "") + parseFloat(num.toFixed(2));
}

function renderSynergyResults(matrix, bonuses, tags) {
    document.getElementById('results-synergy').classList.remove('hidden');
    const avgEl = document.getElementById('synergyAverageDisplay');
    avgEl.innerHTML = `${matrix.rawAverage.toFixed(1)} <span class="sub-value">/ 5.0</span>`;
    if (matrix.rawAverage >= 3.5) avgEl.style.color = 'var(--success)';
    else if (matrix.rawAverage < 2.5) avgEl.style.color = 'var(--danger)';
    else avgEl.style.color = '#fff';

    const baseScoreEl = document.getElementById('synergyTotalDisplay');
    baseScoreEl.innerText = formatScore(matrix.totalScore);
    baseScoreEl.style.color = matrix.totalScore >= 0 ? 'var(--success)' : 'var(--danger)';

    const breakdownBase = document.getElementById('breakdownBaseScore');
    breakdownBase.innerText = formatScore(matrix.totalScore);
    breakdownBase.style.color = matrix.totalScore >= 0 ? 'var(--success)' : 'var(--danger)';

    const breakdownCom = document.getElementById('breakdownComBonus');
    const breakdownArt = document.getElementById('breakdownArtBonus');
    breakdownCom.innerText = formatSimpleScore(bonuses.com);
    breakdownCom.style.color = bonuses.com > 0 ? 'var(--success)' : (bonuses.com < 0 ? 'var(--danger)' : '#fff');
    breakdownArt.innerText = formatSimpleScore(bonuses.art);
    breakdownArt.style.color = bonuses.art > 0 ? '#a0a0ff' : (bonuses.art < 0 ? 'var(--danger)' : '#fff');

    // Tag Cap Logic
    let ngCount = 0;
    if (tags) {
        ngCount = getScoringElementCount(tags);
    }
    
    let tagCap = 6;
    if(ngCount >= 9) tagCap = 9;
    else if(ngCount >= 7) tagCap = 8;
    else if(ngCount >= 5) tagCap = 7;

    const MAX_GAME_SCORE = 9.9; 
    const totalComRaw = matrix.totalScore + bonuses.com;
    const totalArtRaw = matrix.totalScore + bonuses.art;
    
    let displayCom = Math.max(0, totalComRaw * MAX_GAME_SCORE);
    let displayArt = Math.max(0, totalArtRaw * MAX_GAME_SCORE);

    displayCom = Math.min(tagCap, displayCom);
    displayArt = Math.min(tagCap, displayArt);

    const totalComEl = document.getElementById('totalComScore');
    const totalArtEl = document.getElementById('totalArtScore');
    
    function formatFinalRating(val) {
        if (val >= 10) return "10.0";
        return val.toFixed(1);
    }

    totalComEl.innerHTML = formatFinalRating(displayCom);
    totalComEl.style.color = displayCom > 0 ? 'var(--accent)' : 'var(--danger)'; 
    totalArtEl.innerHTML = formatFinalRating(displayArt);
    totalArtEl.style.color = displayArt > 0 ? '#a0a0ff' : 'var(--danger)'; 
    
    let capLabel = document.getElementById('scoreCapLabel');
    if (!capLabel) {
        const rightCol = document.querySelector('#results-synergy .right-col');
        capLabel = document.createElement('div');
        capLabel.id = 'scoreCapLabel';
        capLabel.style.fontSize = '0.75rem';
        capLabel.style.color = '#666';
        capLabel.style.marginTop = '10px';
        capLabel.style.textAlign = 'right';
        rightCol.appendChild(capLabel);
    }
    capLabel.innerHTML = `Max Score Capped at <strong>${tagCap}.0</strong> (${ngCount} Scoring Elements)`;

    const spoilerEl = document.getElementById('spoilerDisplay');
    if (matrix.spoilers.length > 0) {
        let uniqueSpoilers = [...new Set(matrix.spoilers)];
        spoilerEl.innerHTML = uniqueSpoilers.map(s => 
            `<div style="color:var(--danger); padding: 4px 0; border-bottom:1px solid #444;">${s}</div>`
        ).join('');
    } else {
        spoilerEl.innerHTML = `<div style="color: #888; font-style: italic;">No severe conflicts found.</div>`;
    }
    document.getElementById('results-synergy').scrollIntoView({ behavior: 'smooth' });
}

function resetSelectors(context) {
    initializeSelectors(context);

    // If resetting Advertisers, move the calculator back to its initial position
    if (context === 'advertisers') {
        const distCard = document.getElementById('dist-wrapper');
        const anchor = document.getElementById('dist-calc-anchor');
        if(distCard && anchor) {
            anchor.appendChild(distCard);
            distCard.style.marginTop = ""; 
        }
    }

    if (context === 'generator' || context === 'excluded') {
        document.getElementById(`results-generator`).classList.add('hidden');
    } else {
        document.getElementById(`results-${context}`).classList.add('hidden');
    }
}

function transferTagsToAdvertisers() {
    const inputs = collectTagInputs('synergy');
    if (inputs.length === 0) return;
    switchTab('advertisers');
    initializeSelectors('advertisers');
    inputs.forEach(input => {
        const category = input.category;
        const containerId = `inputs-${category.replace(/\s/g, '-')}-advertisers`;
        const container = document.getElementById(containerId);
        if (!container) return;
        const existingSelects = container.querySelectorAll('select');
        let placed = false;
        for (let sel of existingSelects) {
            if (sel.value === "") {
                sel.value = input.id;
                placed = true;
                break;
            }
        }
        if (!placed) {
            addDropdown(category, input.id, 'advertisers');
        }
    });
    const genreInputs = inputs.filter(i => i.category === 'Genre');
    if (genreInputs.length > 1) {
        updateGenreControls('advertisers');
        const genreRows = document.querySelectorAll('#inputs-Genre-advertisers .genre-row');
        genreRows.forEach((row, index) => {
            if (genreInputs[index]) {
                const percentVal = Math.round(genreInputs[index].percent * 100);
                row.querySelector('.percent-input').value = percentVal;
                row.querySelector('.percent-slider').value = percentVal;
                updatePercentSliderTrack(row.querySelector('.percent-slider'));
            }
        });
    }
    analyzeMovie();
}