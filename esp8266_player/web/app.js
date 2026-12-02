// MIMIC page logic: now playing and queue, light, songs, playlists, sound style, motor test,
// settings and firmware update. Talks to the ESP8266's HTTP API (esp8266_player/src/web/
// WebPortal.cpp). The Convert MIDI card is in convert.js, the MIDI -> .stepper conversion in
// converter.js.
//
// The loader at the end of index.html runs the scripts in order: settings.js (SETTINGS),
// converter.js (StepperConverter), this file, then convert.js (openConverter), which uses the
// shared helpers defined here. Every timing, list size and drop-down choice is in settings.js.
//
// Sections:
//   1. Helpers: page elements, formatting, messages
//   2. Talking to the player
//   3. Basic / Advanced mode
//   4. Status: now playing, queue, connection, live indicator
//   5. Player controls: transport, seek, queue settings
//   6. Light
//   7. Songs: list, search, play / rename / delete
//   8. Adding songs: upload (MIDI files go through the Convert MIDI card first)
//   9. Playlists
//  10. Sound style
//  11. Motor test: test buttons, note tester, notes each motor avoids
//  12. Settings: Wi-Fi networks, about, restart, factory reset
//  13. Firmware update
//  14. Start
'use strict';

// =====================================================================================
// 1. Helpers: page elements, formatting, messages
// =====================================================================================

const byId = id => document.getElementById(id);

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

// title: tooltip and screen-reader name, for buttons that only show a symbol.
function makeButton(text, className, onClick, title) {
  const button = makeElement('button', className, text);
  button.onclick = onClick;
  if (title) button.title = title;
  return button;
}

// A list row: name (+ optional muted detail line) on the left, buttons on the right.
function makeListItem(title, detail, buttons) {
  const item = makeElement('div', 'list-item');
  const text = makeElement('div');
  text.append(makeElement('b', '', title));
  if (detail != null) text.append(makeElement('div', 'muted', detail));
  const actions = makeElement('div', 'item-actions');
  actions.append(...buttons);
  item.append(text, actions);
  return item;
}

// Empties a list box; with a message, shows it muted instead of items.
function resetListBox(box, emptyMessage) {
  box.textContent = '';
  box.className = emptyMessage ? 'muted' : '';
  if (emptyMessage) box.textContent = emptyMessage;
}

// Fills a drop-down with a placeholder (value '') and [{ value, text }] options.
function fillSelect(select, placeholder, options) {
  select.textContent = '';
  const first = makeElement('option', '', placeholder);
  first.value = '';
  select.appendChild(first);
  for (const { value, text } of options) {
    const option = makeElement('option', '', text);
    option.value = value;
    select.appendChild(option);
  }
}

// Drop-down lists marked data-choices="<name>" get their options from SETTINGS.choices.<name>.
function fillChoiceLists() {
  document.querySelectorAll('select[data-choices]').forEach(select => {
    const choices = SETTINGS.choices[select.dataset.choices];
    if (!choices) throw new Error('settings.js has no choices.' + select.dataset.choices);
    for (const choice of choices) {
      const option = makeElement('option', '', choice.text);
      option.value = choice.value;
      option.selected = Boolean(choice.selected);
      select.appendChild(option);
    }
  });
}

// 83500 -> "1:23"
function formatTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

// 90061 -> "1 d 1 h 1 min"
function formatDuration(seconds) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds % 86400 / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return (days ? days + ' d ' : '') + (days || hours ? hours + ' h ' : '') + minutes + ' min';
}

// Bytes -> "12 KB" / "1.5 MB"
function formatSize(bytes) {
  return bytes < 1048576 ? Math.round(bytes / 1024) + ' KB' : (bytes / 1048576).toFixed(1) + ' MB';
}

// MIDI note number -> name: 45 -> "A2"; with the pitch: "A2 · 110 Hz"
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = note => NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);
const noteLabel = note => noteName(note) + ' · ' + Math.round(440 * Math.pow(2, (note - 69) / 12)) + ' Hz';

// A message at the bottom of the page for a few seconds.
function showToast(text) {
  const toast = byId('toast');
  toast.textContent = text;
  toast.style.opacity = 1;
  clearTimeout(toast.hideTimer);
  toast.hideTimer = setTimeout(() => { toast.style.opacity = 0; }, SETTINGS.toastMs);
}

// =====================================================================================
// 2. Talking to the player
// =====================================================================================
// The player's Wi-Fi can be weak: every request has a timeout, so a lost answer never leaves the
// page waiting forever, and lists that fail to load are asked for again a little later.

const LIST_TIMEOUT_MS = SETTINGS.network.listTimeoutMs;
const NO_ANSWER = 'No answer from the player';

// MIMIC only takes commands (POST) that carry this header: other websites can't add it to
// requests they send through the browser, so only this page can control MIMIC.
const COMMAND_HEADER = { 'X-MIMIC': '1' };

function request(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || SETTINGS.network.requestTimeoutMs);
  const fetchOptions = Object.assign({ signal: controller.signal, cache: 'no-store' }, options || {});
  if (fetchOptions.method === 'POST') fetchOptions.headers = Object.assign({}, fetchOptions.headers, COMMAND_HEADER);
  return fetch(url, fetchOptions).finally(() => clearTimeout(timer));
}

function getJson(url, timeoutMs) {
  return request(url, null, timeoutMs).then(response => response.json());
}

function post(url, body, timeoutMs) {
  return request(url, body ? { method: 'POST', body } : { method: 'POST' }, timeoutMs);
}

// Runs a failed load again after SETTINGS.network.retryDelayMs.
function retryLater(load) {
  setTimeout(load, SETTINGS.network.retryDelayMs);
}

// POST /api/<path>?<params> for a player command. An optional note is shown in the status line
// at once. The player answers an empty body on success, or an error text; any text is shown.
// Always resolves (also on no answer), after which the status is checked a few times.
function callApi(path, params, note, timeoutMs) {
  if (note) byId('playerState').textContent = note;
  const query = params ? '?' + new URLSearchParams(params) : '';
  return post('/api/' + path + query, null, timeoutMs)
    .then(response => response.text().then(text => {
      if (!response.ok || text) showToast(text);
    }))
    .catch(() => showToast(NO_ANSWER))
    .finally(refreshStatusSoon);
}

// POST of a file with its upload progress in a progress bar (fetch can't report upload
// progress, XMLHttpRequest can). Resolves with the finished request (check .status); rejects
// when the upload broke off or timed out.
function uploadWithProgress(url, form, timeoutMs, progressBar) {
  return new Promise((resolve, reject) => {
    const fill = progressBar.firstElementChild;
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [name, value] of Object.entries(COMMAND_HEADER)) xhr.setRequestHeader(name, value);
    xhr.timeout = timeoutMs;
    progressBar.hidden = false;
    fill.style.width = '0';
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) fill.style.width = (100 * event.loaded / event.total) + '%';
    };
    xhr.onload = () => resolve(xhr);
    xhr.onerror = xhr.ontimeout = () => reject(new Error('upload failed'));
    xhr.send(form);
  });
}

// =====================================================================================
// 3. Basic / Advanced mode
// =====================================================================================
// Basic = listening (songs, playlists, playing, light); Advanced adds sound styles, the motor
// test, adding songs and the full settings (everything marked "advanced-only" in index.html).
// The choice is remembered in this browser.

const PAGE_MODE_KEY = 'pageMode';

function setPageMode(advanced, remember) {
  document.body.classList.toggle('advanced', advanced);
  byId('basicModeButton').classList.toggle('selected', !advanced);
  byId('advancedModeButton').classList.toggle('selected', advanced);
  if (remember) {
    try { localStorage.setItem(PAGE_MODE_KEY, advanced ? 'advanced' : 'basic'); } catch (error) { /* storage blocked */ }
  }
}

function setUpPageMode() {
  let saved = null;
  try { saved = localStorage.getItem(PAGE_MODE_KEY); } catch (error) { /* storage blocked */ }
  setPageMode(saved === 'advanced', false);
  byId('basicModeButton').onclick = () => setPageMode(false, true);
  byId('advancedModeButton').onclick = () => setPageMode(true, true);
}

// =====================================================================================
// 4. Status: now playing, queue, connection, live indicator (GET /status every second)
// =====================================================================================

let playerStatus = {};          // last /status answer
let statusRequestBusy = false;  // one /status request at a time on a slow link
let lastWifiState = null;       // to open the Wi-Fi section only when the connection is lost
let lastStatusMs = 0;           // when the last /status answer arrived (0 = none yet)

function refreshStatus() {
  if (statusRequestBusy) return;
  statusRequestBusy = true;
  getJson('/status', SETTINGS.network.statusTimeoutMs)
    .then(status => {
      playerStatus = status;
      markLive();
      showNowPlaying(status);
      showQueue(status.queue || {});
      showConnection(status);
      showLight(status.light);
    })
    .catch(() => { byId('playerState').textContent = 'No connection to the player'; })
    .finally(() => { statusRequestBusy = false; });
}

// After a button press the player needs a moment: check the result quickly a few times
// instead of waiting for the next regular check.
function refreshStatusSoon() {
  SETTINGS.status.refreshAfterButtonMs.forEach(delay => setTimeout(refreshStatus, delay));
}

// Live indicator: the dots blink green on every fresh /status answer. After
// SETTINGS.status.staleAfterMs without one they turn red and count the seconds, so it is always
// clear whether the page is up to date, without reloading it.
function markLive() {
  lastStatusMs = Date.now();
  document.querySelectorAll('.live-dot').forEach(dot => {
    dot.classList.remove('blink');
    void dot.offsetWidth;  // restarts the blink animation
    dot.classList.add('blink');
  });
  showLive();
}

function showLive() {
  const age = Date.now() - lastStatusMs;
  const stale = lastStatusMs > 0 && age > SETTINGS.status.staleAfterMs;
  document.querySelectorAll('.live-dot').forEach(dot => {
    dot.classList.toggle('ok', lastStatusMs > 0 && !stale);
    dot.classList.toggle('stale', stale);
  });
  byId('liveIndicator').classList.toggle('bad', stale);
  byId('liveText').textContent = !lastStatusMs ? 'connecting…'
    : stale ? 'no answer for ' + Math.round(age / 1000) + ' s' : 'live' + temperatureText();
}

// Temperature sensors on the GT2560 (driver heatsink / motors), in °C; empty sockets left out.
function knownTemperatures(status) {
  return (status.temps || []).filter(t => t !== null).map(t => Math.round(t));
}

// For the live indicator: " · 34 °C", several as " · 34 · 41 °C", none: "".
function temperatureText() {
  const temps = knownTemperatures(playerStatus);
  return temps.length ? ' · ' + temps.join(' · ') + ' °C' : '';
}

function showNowPlaying(status) {
  const playing = status.mode === 'song';
  const testing = status.mode === 'test';
  let state = status.msg || 'Ready';
  if (playing) state = status.paused ? 'Paused' : 'Playing';
  else if (testing) state = 'Motor test';
  byId('playerState').textContent = state;
  byId('songTitle').textContent = playing ? status.song
    : testing ? (status.motor >= MOTOR_NAMES.length ? 'All motors' : 'Motor ' + status.motor) : '';
  const seekBar = byId('seekBar');
  seekBar.disabled = !playing || !status.len;
  if (!seekDragging) {  // while the user drags, the bar and the time show where they drag to
    seekBar.value = playing && status.len ? Math.min(1000, Math.round(1000 * status.t / status.len)) : 0;
    byId('timeElapsed').textContent = formatTime(playing ? status.t : 0);
  }
  byId('timeTotal').textContent = formatTime(playing ? status.len : 0);
  byId('backButton').disabled = byId('forwardButton').disabled = !playing;
  byId('pauseButton').disabled = !playing;
  byId('pauseButton').textContent = status.paused ? 'Resume' : 'Pause';
}

function showQueue(queue) {
  byId('prevButton').disabled = !queue.active;
  byId('nextButton').disabled = !queue.active;
  const waitingForNext = queue.active && queue.wait > 0;  // pause between songs
  if (waitingForNext) {
    byId('playerState').textContent = 'Next song in ' + Math.ceil(queue.wait / 1000) + ' s';
    byId('songTitle').textContent = queue.next;
  }
  let info = '';
  if (queue.active) {
    if (queue.size > 1) info += 'Song ' + queue.pos + ' of ' + queue.size + ' · ';
    info += queue.source;
    if (queue.shuffle) info += ' · shuffled';
    if (queue.next && !waitingForNext) info += ' · next: ' + queue.next;
  }
  byId('queueInfo').textContent = info;
  // Do not overwrite a drop-down the user is choosing in right now.
  if (document.activeElement !== byId('repeatMode')) {
    byId('repeatMode').value = queue.repeat || 'off';
  }
  if (document.activeElement !== byId('restBetweenSongs')) {
    byId('restBetweenSongs').value = String(queue.rest != null ? queue.rest : 2);  // older firmware: 2 s
  }
}

// Settings card: Wi-Fi, address, GT2560 and temperature rows.
function showConnection(status) {
  const connected = status.wifi === 'CONNECTED';
  const wifi = byId('wifiStatus');
  wifi.textContent = status.wifi + (status.ssid ? ' · ' + status.ssid : '') + (status.rssi ? ' · ' + status.rssi + ' dBm' : '');
  wifi.className = connected ? 'ok' : 'bad';
  byId('networkAddress').textContent = connected
    ? status.ip + (status.host ? ' · ' + status.host : '')
    : (status.ap ? 'hotspot ' + status.ap : '-');
  const gt = byId('gt2560Status');
  gt.textContent = status.gt ? 'connected · v' + status.gtver : 'NOT CONNECTED';
  gt.className = status.gt ? 'ok' : 'bad';
  const temps = knownTemperatures(status);
  byId('temperatureStatus').textContent = temps.length ? temps.map(t => t + ' °C').join(' · ') : 'no sensor';
  // Not connected: open the Wi-Fi settings, but only on first load or when the connection was
  // just lost, so the user can still close them. They are in Advanced mode, so the page shows
  // it (without remembering it): the first-time setup needs them.
  if (!connected && (lastWifiState === null || lastWifiState === 'CONNECTED')) {
    setPageMode(true, false);
    byId('wifiSection').open = true;
  }
  lastWifiState = status.wifi;
}

// =====================================================================================
// 5. Player controls: transport, seek, queue settings
// =====================================================================================

let seekDragging = false;  // the user is dragging the position bar

function togglePause() {
  if (playerStatus.paused) callApi('resume', null, 'Resuming…');
  else callApi('pause', null, 'Pausing…');
}

// Jumps to a position in the playing song (MIMIC restarts the song at that point).
function seekTo(ms) {
  if (playerStatus.mode !== 'song' || !playerStatus.len) return;
  ms = Math.max(0, Math.min(playerStatus.len - 1000, Math.round(ms)));
  playerStatus.t = ms;  // shown right away; the next status confirms it
  byId('timeElapsed').textContent = formatTime(ms);
  byId('seekBar').value = Math.round(1000 * ms / playerStatus.len);
  callApi('seek', { ms }, 'Jumping to ' + formatTime(ms) + '…');
}

function setUpSeeking() {
  const seekBar = byId('seekBar');
  const draggedMs = () => seekBar.value / 1000 * (playerStatus.len || 0);
  seekBar.oninput = () => {
    seekDragging = true;
    byId('timeElapsed').textContent = formatTime(draggedMs());
  };
  seekBar.onchange = () => {
    seekDragging = false;
    seekTo(draggedMs());
  };
  byId('backButton').onclick = () => seekTo((playerStatus.t || 0) - SETTINGS.player.seekStepMs);
  byId('forwardButton').onclick = () => seekTo((playerStatus.t || 0) + SETTINGS.player.seekStepMs);
}

function setUpPlayerControls() {
  setUpSeeking();
  byId('prevButton').onclick = () => callApi('prev', null, 'Previous…');
  byId('pauseButton').onclick = togglePause;
  byId('stopButton').onclick = () => callApi('stop', null, 'Stopping…');
  byId('nextButton').onclick = () => callApi('next', null, 'Next…');
  byId('playAllButton').onclick = () => callApi('queue', { source: 'all' }, 'Playing all songs…');
  byId('shuffleAllButton').onclick = () => callApi('queue', { source: 'all', shuffle: 1 }, 'Shuffling all songs…');
  byId('repeatMode').onchange = event => callApi('queue-settings', { repeat: event.target.value });
  byId('restBetweenSongs').onchange = event => callApi('queue-settings', { rest: event.target.value });
}

// =====================================================================================
// 6. Light: 12 V strip on the GT2560's FAN output (POST /api/light)
// =====================================================================================
// The player saves the setting, so it is the same after a power cut. The page shows a change
// at once and ignores the player's status for a moment, so a status that was already on its
// way doesn't flip the button back.

let lightShown = null;  // what the page shows (null = no status from the player yet)
let lightHoldUntil = 0;

function toggleLight() {
  if (lightShown === null) return;
  lightShown = !lightShown;
  lightHoldUntil = Date.now() + SETTINGS.light.holdAfterPressMs;
  drawLight();
  callApi('light', { on: lightShown ? 1 : 0 });
}

function showLight(light) {
  if (!light || Date.now() < lightHoldUntil) return;
  lightShown = light.on;
  drawLight();
}

// Green "Turn on" / red "Turn off".
function drawLight() {
  const button = byId('lightButton');
  button.textContent = lightShown ? 'Turn off' : 'Turn on';
  button.className = lightShown ? 'light-off' : 'light-on';
  byId('lightState').textContent = lightShown ? 'On' : 'Off';
}

function setUpLight() {
  byId('lightButton').onclick = toggleLight;
}

// =====================================================================================
// 7. Songs: list with search and "Show more", play / rename / delete
// =====================================================================================

const SONGS_PER_PAGE = SETTINGS.songs.perPage;
let allSongs = [];                  // [{ name, len, notes, bytes }] from /api/songs
let songsShown = SONGS_PER_PAGE;    // grows with "Show more", back to one page on a new search

function loadSongs() {
  getJson('/api/songs', LIST_TIMEOUT_MS)
    .then(answer => {
      allSongs = answer.songs;
      renderSongs();
      if (playlistBeingEdited) renderPlaylistEditor();  // "(missing)" marks and the song drop-down
      loadPlaylists();
      byId('storageUsed').textContent = formatSize(answer.used) + ' of ' + formatSize(answer.total) + ' used';
    })
    .catch(error => {
      // Say why instead of showing "Loading…" forever, then try again.
      console.error('loading the song list failed:', error);
      if (!allSongs.length) resetListBox(byId('songList'), describeLoadError(error) + ' Trying again…');
      retryLater(loadSongs);
    });
}

function describeLoadError(error) {
  if (error && error.name === 'AbortError') return 'The player took too long to send the song list.';
  if (error instanceof TypeError) return 'No connection to the player.';
  return 'Could not show the song list (' + (error && error.message ? error.message : error) + ').';
}

// "kleine nacht" finds "Eine_kleine_Nachtmusik": case, "_" and "-" are ignored, every word must match.
function simplifyForSearch(text) {
  return text.toLowerCase().replace(/[_-]+/g, ' ');
}

function matchesSearch(name, query) {
  const simpleName = simplifyForSearch(name);
  return simplifyForSearch(query).split(' ').every(word => simpleName.includes(word));
}

function renderSongs() {
  const box = byId('songList');
  const query = byId('songSearch').value.trim();
  const found = allSongs.filter(song => matchesSearch(song.name, query));
  if (!allSongs.length) resetListBox(box, 'No songs yet. Add some in Advanced mode.');
  else if (!found.length) resetListBox(box, 'No song matches "' + query + '".');
  else resetListBox(box);
  for (const song of found.slice(0, songsShown)) {
    const detail = formatTime(song.len) + ' · ' + song.notes + ' notes · ' + formatSize(song.bytes);
    box.appendChild(makeListItem(song.name, detail, [
      makeButton('Play', '', () => playSong(song.name)),
      makeButton('✎', 'ghost advanced-only', () => renameSong(song.name), 'Rename'),
      makeButton('✕', 'danger advanced-only', () => deleteSong(song.name), 'Delete'),
    ]));
  }
  const hiddenCount = found.length - songsShown;
  const moreButton = byId('showMoreSongsButton');
  moreButton.hidden = hiddenCount <= 0;
  moreButton.textContent = 'Show more (' + hiddenCount + ' left)';
}

function playSong(name) {
  byId('songTitle').textContent = name;
  callApi('play', { song: name }, 'Starting…');
}

function renameSong(name) {
  const newName = prompt('New name for "' + name + '":', name);
  if (newName && newName !== name) callApi('rename', { song: name, to: newName }).then(loadSongs);
}

function deleteSong(name) {
  if (confirm('Delete "' + name + '"?')) callApi('delete', { song: name }).then(loadSongs);
}

// The player answers /api/demos at once and writes the songs right after, so the list is
// reloaded a little later (song requests wait until the writing is done).
function restoreDemoSongs(event) {
  event.preventDefault();
  if (confirm('Copy the built-in songs back? Songs with the same names are replaced.')) {
    callApi('demos').then(() => setTimeout(loadSongs, SETTINGS.songs.reloadAfterDemosMs));
  }
}

function setUpSongs() {
  byId('songSearch').oninput = () => {  // filters live on every keystroke
    songsShown = SONGS_PER_PAGE;
    renderSongs();
  };
  byId('showMoreSongsButton').onclick = () => {
    songsShown += SONGS_PER_PAGE;
    renderSongs();
  };
  byId('restoreDemosLink').onclick = restoreDemoSongs;
  byId('songFileInput').onchange = event => {
    if (event.target.files.length) uploadFiles([...event.target.files]);
  };
}

// =====================================================================================
// 8. Adding songs: upload (POST /api/upload)
// =====================================================================================

// A .mid file opens the Convert MIDI card (convert.js): instruments and settings are chosen
// there and it is converted to .stepper here in the browser. A .stepper file is uploaded as it is.
// Resolves with a list of { blob, name, info } to upload (the Convert card may hand over one
// song or several), or an empty list when the conversion was cancelled.
async function prepareUploads(file) {
  const isMidi = /\.midi?$/i.test(file.name);
  if (!isMidi) return [{ blob: file, name: file.name.replace(/\.[^.]*$/, ''), info: '' }];
  const result = await openConverter(file);
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

// One song to the player. Resolves when done, whether it worked or not (the toast says which).
async function uploadSong(upload, label) {
  const form = new FormData();
  form.append('file', upload.blob, upload.name + '.stepper');
  showToast('Uploading "' + upload.name + '"' + upload.info + '… ' + label);
  try {
    const xhr = await uploadWithProgress('/api/upload?name=' + encodeURIComponent(upload.name), form,
      SETTINGS.network.uploadTimeoutMs, byId('uploadBar'));
    if (xhr.status === 200) showToast('Added "' + upload.name + '"' + upload.info);
    else showToast('"' + upload.name + '": ' + xhr.responseText);
  } catch (error) {
    showToast('"' + upload.name + '": upload failed');
  }
}

// Uploads the chosen files one after another (the player stores one upload at a time).
async function uploadFiles(files) {
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    let uploads;
    try {
      uploads = await prepareUploads(file);
    } catch (error) {
      showToast('"' + file.name + '": ' + error.message);
      continue;
    }
    for (let i = 0; i < uploads.length; i++) {
      const label = uploads.length > 1 ? '(' + (i + 1) + ' of ' + uploads.length + ')'
        : '(' + (index + 1) + ' of ' + files.length + ')';
      await uploadSong(uploads[i], label);
    }
  }
  byId('uploadBar').hidden = true;
  byId('songFileInput').value = '';
  loadSongs();
}

// =====================================================================================
// 9. Playlists: list, play, shuffle, delete, and an editor for an ordered song list
// =====================================================================================

let playlistBeingEdited = null;  // { originalName ('' for a new one), songs: [names] } or null

function loadPlaylists() {
  getJson('/api/playlists', LIST_TIMEOUT_MS)
    .then(answer => renderPlaylists(answer.playlists))
    .catch(() => retryLater(loadPlaylists));
}

function renderPlaylists(playlists) {
  const box = byId('playlistList');
  resetListBox(box, playlists.length ? null : 'No playlists yet.');
  for (const playlist of playlists) {
    const count = playlist.songs.length + ' song' + (playlist.songs.length === 1 ? '' : 's');
    const play = shuffle => callApi('queue', Object.assign({ source: 'playlist', name: playlist.name }, shuffle ? { shuffle: 1 } : {}),
      shuffle ? 'Shuffling…' : 'Starting…');
    box.appendChild(makeListItem(playlist.name, count, [
      makeButton('Play', '', () => play(false)),
      makeButton('🔀', 'ghost', () => play(true), 'Shuffle'),
      makeButton('✎', 'ghost', () => openPlaylistEditor(playlist), 'Edit'),
      makeButton('✕', 'danger', () => deletePlaylist(playlist.name), 'Delete'),
    ]));
  }
}

function deletePlaylist(name) {
  if (confirm('Delete playlist "' + name + '"? The songs stay on the player.')) {
    callApi('playlist-delete', { name }).then(loadPlaylists);
  }
}

// playlist = an entry of /api/playlists to edit, or null for a new one.
function openPlaylistEditor(playlist) {
  playlistBeingEdited = {
    originalName: playlist ? playlist.name : '',
    songs: playlist ? playlist.songs.slice() : [],
  };
  byId('playlistName').value = playlistBeingEdited.originalName;
  byId('playlistEditor').hidden = false;
  renderPlaylistEditor();
  byId('playlistName').focus();
}

function closePlaylistEditor() {
  playlistBeingEdited = null;
  byId('playlistEditor').hidden = true;
}

function renderPlaylistEditor() {
  const songs = playlistBeingEdited.songs;
  const songNames = allSongs.map(song => song.name);
  const box = byId('playlistSongs');
  resetListBox(box, songs.length ? null : 'No songs yet: add some below.');
  songs.forEach((name, i) => {
    const label = makeElement('div', '', (i + 1) + '. ' + name);
    if (!songNames.includes(name)) {  // deleted or renamed since the playlist was saved
      label.className = 'muted';
      label.textContent += ' (missing)';
    }
    const moveBy = offset => {
      [songs[i], songs[i + offset]] = [songs[i + offset], songs[i]];
      renderPlaylistEditor();
    };
    const upButton = makeButton('↑', 'ghost', () => moveBy(-1), 'Move up');
    const downButton = makeButton('↓', 'ghost', () => moveBy(1), 'Move down');
    upButton.disabled = i === 0;
    downButton.disabled = i === songs.length - 1;
    const removeButton = makeButton('✕', 'danger', () => {
      songs.splice(i, 1);
      renderPlaylistEditor();
    }, 'Remove from the playlist');
    const actions = makeElement('div', 'item-actions');
    actions.append(upButton, downButton, removeButton);
    const item = makeElement('div', 'list-item');
    item.append(label, actions);
    box.appendChild(item);
  });
  fillSelect(byId('playlistAddSong'), 'Choose a song…', songNames.map(name => ({ value: name, text: name })));
}

// Saves under the new name; a renamed playlist is saved first, then the old name deleted.
async function savePlaylist() {
  const name = byId('playlistName').value.trim();
  const { originalName, songs } = playlistBeingEdited;
  try {
    const body = new URLSearchParams({ name, songs: songs.join('\n') });
    const response = await post('/api/playlist', body, LIST_TIMEOUT_MS);
    const text = await response.text();
    if (!response.ok) {
      showToast(text);
      return;
    }
    if (originalName && originalName !== name) {
      await post('/api/playlist-delete?name=' + encodeURIComponent(originalName));
    }
    showToast('Saved "' + name + '"');
    closePlaylistEditor();
    loadPlaylists();
  } catch (error) {
    showToast(NO_ANSWER);
  }
}

function setUpPlaylists() {
  byId('playlistName').maxLength = SETTINGS.songs.maxNameLength;
  byId('newPlaylistButton').onclick = () => openPlaylistEditor(null);
  byId('playlistAddSong').onchange = event => {
    if (!event.target.value) return;
    playlistBeingEdited.songs.push(event.target.value);
    renderPlaylistEditor();
  };
  byId('playlistAddAllButton').onclick = () => {
    for (const song of allSongs) {
      if (!playlistBeingEdited.songs.includes(song.name)) playlistBeingEdited.songs.push(song.name);
    }
    renderPlaylistEditor();
  };
  byId('playlistCancelButton').onclick = closePlaylistEditor;
  byId('playlistSaveButton').onclick = savePlaylist;
}

// =====================================================================================
// 10. Sound style: preset buttons + fine-tune drop-downs, all from /api/sound
// =====================================================================================
// GET /api/sound: { style, styles: [{ id, name, desc }], s: { key: value } }. The fine-tune
// drop-downs carry their key in data-sound-key (index.html).

function loadSound() {
  getJson('/api/sound', LIST_TIMEOUT_MS)
    .then(answer => {
      renderSoundStyles(answer);
      document.querySelectorAll('[data-sound-key]').forEach(select => {
        select.value = String(answer.s[select.dataset.soundKey]);
      });
    })
    .catch(() => retryLater(loadSound));
}

function renderSoundStyles(answer) {
  const box = byId('soundStyles');
  box.textContent = '';
  for (const style of answer.styles) {
    const button = makeButton(style.name, style.id === answer.style ? 'selected' : '', () => chooseStyle(style), style.desc);
    button.dataset.styleId = style.id;
    box.appendChild(button);
  }
  // Fine-tuned settings that match no preset show as an extra "Custom" style.
  if (answer.style === 'custom') {
    box.appendChild(makeButton('Custom', 'selected', () => { byId('fineTune').open = true; }));
  }
  const current = answer.styles.find(style => style.id === answer.style);
  byId('soundStyleDescription').textContent = current ? current.desc : 'Your own settings (see Fine-tune).';
}

function chooseStyle(style) {
  // Marked at once, before the player answers ("Custom" loses its mark too).
  document.querySelectorAll('#soundStyles button').forEach(button => {
    button.classList.toggle('selected', button.dataset.styleId === style.id);
  });
  post('/api/sound?style=' + encodeURIComponent(style.id))
    .then(response => response.text().then(text => {
      showToast(response.ok ? 'Style: ' + style.name + ' (from the next note)' : text);
      loadSound();
    }))
    .catch(() => showToast(NO_ANSWER));
}

function setUpSound() {
  document.querySelectorAll('[data-sound-key]').forEach(select => {
    select.onchange = () => {
      post('/api/sound?' + new URLSearchParams({ key: select.dataset.soundKey, value: select.value }))
        .then(response => response.text().then(text => {
          if (!response.ok) showToast(text);
          loadSound();
        }))
        .catch(() => showToast(NO_ANSWER));
    };
  });
}

// =====================================================================================
// 11. Motor test: test buttons, note tester, notes each motor avoids
// =====================================================================================

const MOTOR_NAMES = ['X', 'Y', 'Z', 'E0', 'E1'];  // GT2560 driver sockets, motor 0-4

// 2 -> "2 · Z", 'all' -> "all motors"
const motorLabel = motor => motor === 'all' ? 'all motors' : motor + ' · ' + MOTOR_NAMES[motor];

// The test buttons carry the "motor" parameter of /api/test in data-motor (index.html).
function setUpMotorTestButtons() {
  document.querySelectorAll('[data-motor]').forEach(button => {
    const motor = button.dataset.motor;
    button.onclick = () => callApi('test', { motor }, motor === 'all' ? 'Testing all motors…' : 'Testing motor ' + motor + '…');
  });
}

// ---------------------------------------------------------------- note tester
// One note on one motor for 1-3 s, to find the notes that make the guitar rattle. A marked
// note goes onto that motor's avoid list on MIMIC (see "notes each motor avoids" below).

function setUpNoteTester() {
  const tester = SETTINGS.tester;
  const motor = byId('testerMotor');
  MOTOR_NAMES.forEach((name, index) => motor.add(new Option(motorLabel(index), index)));
  motor.add(new Option(motorLabel('all'), 'all'));
  tester.lengthsMs.forEach(ms => byId('testerLength').add(new Option(ms / 1000 + ' s', ms)));
  const note = byId('testerNote');
  for (let n = tester.lowestNote; n <= tester.highestNote; n++) note.add(new Option(noteLabel(n), n));
  note.value = tester.startNote;

  const step = delta => {
    const next = Number(note.value) + delta;
    if (next < tester.lowestNote || next > tester.highestNote) return;
    note.value = next;
    playTesterNote();
  };
  byId('testerDown').onclick = () => step(-1);
  byId('testerUp').onclick = () => step(1);
  byId('testerPlay').onclick = playTesterNote;
  byId('testerStop').onclick = () => callApi('stop', null, 'Stopping…');
  byId('testerMark').onclick = toggleMarkedNote;
  note.onchange = motor.onchange = showMarkedNote;
  showMarkedNote();
}

function playTesterNote() {
  const motor = byId('testerMotor').value;
  const note = Number(byId('testerNote').value);
  const ms = byId('testerLength').value;
  const params = { motor, note, ms };
  if (motor === 'all') params.together = 1;  // every motor at once (the "All" test button plays them in turn)
  callApi('test', params, 'Testing ' + noteName(note) + ' on ' + motorLabel(motor === 'all' ? 'all' : Number(motor)) + '…');
}

// The motors the tester's choice stands for ("all" = every motor).
function testerMotors() {
  const value = byId('testerMotor').value;
  return value === 'all' ? MOTOR_NAMES.map((name, index) => index) : [Number(value)];
}

function currentNoteMarked() {
  const note = Number(byId('testerNote').value);
  return !!motorAvoid && testerMotors().every(motor => motorAvoid.sets[motor].has(note));
}

function showMarkedNote() {
  byId('testerMark').textContent = currentNoteMarked() ? 'Unmark' : 'Mark as rattling';
}

// Puts the note on (or takes it off) the avoid list of the chosen motor(s), on MIMIC.
function toggleMarkedNote() {
  if (!motorAvoid) return;
  const note = Number(byId('testerNote').value);
  const avoid = currentNoteMarked() ? 0 : 1;
  Promise.all(testerMotors().map(motor =>
    post('/api/motors-mark?' + new URLSearchParams({ motor: MOTOR_NAMES[motor], note, avoid }))))
    .then(responses => {
      const ok = responses.every(response => response.ok);
      showToast(!ok ? 'The player refused the change'
        : noteName(note) + (avoid ? ' marked: songs play it on another motor' : ' unmarked'));
      loadMotorAvoid();
    })
    .catch(() => showToast(NO_ANSWER));
}

// ---------------------------------------------------------------- notes each motor avoids
// GET /api/motors: { enabled, motors: [{ name, avoid: "41,44-45", less }] }. One text field per
// motor (its avoid list) and a "use only when the others are busy" box.

let motorAvoid = null;  // { enabled, sets: [Set of notes per motor] } once loaded

// "41, 44-46" -> Set {41, 44, 45, 46}
function parseNoteList(text) {
  const notes = new Set();
  for (const item of text.split(',').map(part => part.trim()).filter(Boolean)) {
    const [from, to] = item.split('-').map(Number);
    for (let n = from; n <= (to === undefined ? from : to); n++) notes.add(n);
  }
  return notes;
}

function loadMotorAvoid() {
  getJson('/api/motors', LIST_TIMEOUT_MS)
    .then(answer => {
      motorAvoid = { enabled: answer.enabled, sets: answer.motors.map(motor => parseNoteList(motor.avoid)) };
      byId('motorAvoidOn').checked = answer.enabled;
      renderMotorAvoidLists(answer.motors);
      showMarkedNote();
    })
    .catch(() => retryLater(loadMotorAvoid));
}

function renderMotorAvoidLists(motors) {
  const box = byId('motorAvoidLists');
  box.textContent = '';
  motors.forEach((motor, index) => {
    const names = [...motorAvoid.sets[index]].map(noteName);
    const label = makeElement('label', '', motorLabel(index) + (names.length ? ' (' + names.length + ' notes)' : ''));
    label.htmlFor = 'motorAvoid' + index;
    const input = makeElement('input');
    input.id = 'motorAvoid' + index;
    input.value = motor.avoid.replace(/,/g, ', ');
    input.placeholder = 'plays every note';
    input.title = names.join(' ');
    const less = makeElement('label', 'check');
    const lessBox = makeElement('input');
    lessBox.type = 'checkbox';
    lessBox.id = 'motorLess' + index;
    lessBox.checked = motor.less;
    less.append(lessBox, ' Use only when the other motors are busy');
    box.append(label, input, less);
  });
}

// POST /api/motors?enabled=&X=41,44-45&...&less=X,E1 (motor names as in MOTOR_NAMES).
function saveMotorAvoid() {
  const params = { enabled: byId('motorAvoidOn').checked ? 1 : 0 };
  const less = [];
  MOTOR_NAMES.forEach((name, index) => {
    const input = byId('motorAvoid' + index);
    if (input) params[name] = input.value.replace(/\s+/g, '');
    const lessBox = byId('motorLess' + index);
    if (lessBox && lessBox.checked) less.push(name);
  });
  if (byId('motorLess0')) params.less = less.join(',');
  post('/api/motors?' + new URLSearchParams(params))
    .then(response => response.text().then(text => {
      showToast(response.ok ? 'Saved: from the next song' : text);
      loadMotorAvoid();
    }))
    .catch(() => showToast(NO_ANSWER));
}

function restoreMotorAvoidDefaults() {
  if (!confirm('Replace the lists with this guitar\'s defaults (from the firmware)?')) return;
  post('/api/motors?defaults=1')
    .then(response => response.text().then(text => {
      showToast(response.ok ? 'Defaults restored' : text);
      loadMotorAvoid();
    }))
    .catch(() => showToast(NO_ANSWER));
}

function setUpMotorTest() {
  setUpMotorTestButtons();
  setUpNoteTester();
  byId('motorAvoidSave').onclick = saveMotorAvoid;
  byId('motorAvoidOn').onchange = saveMotorAvoid;
  byId('motorAvoidDefaults').onclick = restoreMotorAvoidDefaults;
}

// =====================================================================================
// 12. Settings: Wi-Fi networks, about this player, restart, factory reset
// =====================================================================================

// The player scans in the background: it answers { scanning: true } until the list is ready.
function scanNetworks() {
  getJson('/scan', LIST_TIMEOUT_MS)
    .then(answer => {
      if (answer.scanning) {
        setTimeout(scanNetworks, SETTINGS.wifi.scanPollMs);
        return;
      }
      fillSelect(byId('scannedNetworks'),
        answer.networks.length ? 'Choose a network…' : 'No networks found',
        answer.networks.map(network => ({
          value: network.ssid,
          text: network.ssid + ' (' + network.rssi + ' dBm' + (network.open ? ', open' : '') + ')',
        })));
    })
    .catch(() => retryLater(scanNetworks));
}

// /api/info fills both the saved networks list and the "About this player" table.
function loadPlayerInfo() {
  getJson('/api/info', LIST_TIMEOUT_MS)
    .then(info => {
      renderSavedNetworks(info.networks);
      renderAbout(info);
    })
    .catch(() => retryLater(loadPlayerInfo));
}

function renderSavedNetworks(networks) {
  const box = byId('savedNetworks');
  resetListBox(box, networks.length ? null : 'No saved networks.');
  for (const network of networks) {
    const item = makeElement('div', 'list-item');
    const name = makeElement('div', network.current ? 'ok' : '', network.ssid + (network.current ? ' · connected' : ''));
    item.append(name, makeButton('✕', 'danger', () => removeNetwork(network), 'Remove'));
    box.appendChild(item);
  }
}

function removeNetwork(network) {
  const warning = network.current ? ' The player is using it now and switches to another saved network.' : '';
  if (confirm('Remove "' + network.ssid + '"?' + warning)) {
    callApi('wifi-remove', { ssid: network.ssid }).then(() => setTimeout(loadPlayerInfo, SETTINGS.wifi.reloadAfterRemoveMs));
  }
}

function renderAbout(info) {
  const rows = [
    ['Player firmware', info.fw],
    ['GT2560 firmware', info.gt ? info.gtver : 'not connected'],
    ['Running for', formatDuration(info.up)],
    ['Free memory', formatSize(info.heap) + ' (largest block ' + formatSize(info.block) + ')'],
    ['Storage', formatSize(info.used) + ' of ' + formatSize(info.total)],
    ['Library', info.songs + ' songs · ' + info.playlists + ' playlists'],
    ['Setup hotspot', info.ap],
    ['Name on the network', info.host],
    ['Last start', info.reset],
    ['ESP8266 core', info.core],
  ];
  const table = byId('playerInfo');
  resetListBox(table);
  for (const [label, value] of rows) {
    const row = makeElement('div', 'row');
    row.append(makeElement('span', '', label), makeElement('span', '', value));
    table.appendChild(row);
  }
}

// The player switches networks right after answering, so the answer can get lost: that is
// reported as probably saved rather than as an error.
function saveNetwork(event) {
  event.preventDefault();
  showToast('Saving…');
  const body = new URLSearchParams({ ssid: byId('networkSsid').value, pass: byId('networkPassword').value });
  post('/save', body, LIST_TIMEOUT_MS)
    .then(response => response.text())
    .then(text => showToast(text || 'Saved'))
    .then(() => setTimeout(loadPlayerInfo, SETTINGS.wifi.reloadAfterSaveMs))
    .catch(() => showToast('Saved. If this page stops updating, open MIMIC's .local address again or find its new address in your router.'));
}

function forgetAllNetworks() {
  if (!confirm('Forget ALL saved Wi-Fi networks and open the setup hotspot?')) return;
  post('/forget')
    .then(response => response.text())
    .then(text => showToast(text || 'Networks forgotten'))
    .catch(() => showToast(NO_ANSWER));
}

function restartPlayer() {
  if (confirm('Restart the player? The music stops.')) callApi('restart');
}

function factoryReset() {
  const typed = prompt('This erases ALL songs, playlists, Wi-Fi networks and settings.\nType RESET to confirm:');
  if (typed === 'RESET') callApi('factory-reset', { confirm: 'RESET' });
  else if (typed !== null) showToast('Not confirmed: nothing was erased');
}

function setUpSettings() {
  byId('wifiSection').ontoggle = () => {
    if (byId('wifiSection').open) {
      scanNetworks();
      loadPlayerInfo();
    }
  };
  byId('aboutSection').ontoggle = () => {
    if (byId('aboutSection').open) loadPlayerInfo();
  };
  byId('scannedNetworks').onchange = event => {
    if (event.target.value) byId('networkSsid').value = event.target.value;
  };
  byId('addNetworkForm').onsubmit = saveNetwork;
  byId('forgetNetworksButton').onclick = forgetAllNetworks;
  byId('restartButton').onclick = restartPlayer;
  byId('factoryResetButton').onclick = factoryReset;
}

// =====================================================================================
// 13. Firmware update
// =====================================================================================
// The .bin (from tools/build_update.ps1) goes to /api/update, MIMIC restarts into it, and the
// page reloads itself once MIMIC answers again, so the new page loads too.

function showInstalledVersions() {
  getJson('/api/info', LIST_TIMEOUT_MS)
    .then(info => { byId('updateInfo').textContent = 'Installed: Wi-Fi board ' + info.fw + ' · motor board ' + (info.gtver || '?'); })
    .catch(() => { byId('updateInfo').textContent = ''; });
}

function startFirmwareUpdate() {
  const file = byId('updateFileInput').files[0];
  if (!file) return;
  if (!/\.bin$/i.test(file.name)) {
    showToast('Choose the firmware file (.bin)');
    return;
  }
  if (!confirm('Install "' + file.name + '"? MIMIC restarts afterwards. Songs and settings are kept.')) return;
  uploadFirmware(file);
}

async function uploadFirmware(file) {
  const button = byId('updateButton');
  const bar = byId('updateBar');
  const note = byId('updateNote');
  const failed = message => {
    note.textContent = '';
    showToast(message);
    button.disabled = false;
    bar.hidden = true;
  };
  button.disabled = true;
  const form = new FormData();
  form.append('firmware', file, file.name);
  note.textContent = 'Uploading… keep this page open';
  let xhr;
  try {
    // ?size: MIMIC installs it only when all of it arrived.
    xhr = await uploadWithProgress('/api/update?size=' + file.size, form, SETTINGS.network.updateTimeoutMs, bar);
  } catch (error) {
    failed('The upload broke off. The old version is still running.');
    return;
  }
  if (xhr.status !== 200) {
    failed(xhr.responseText || 'Update failed');
    return;
  }
  note.textContent = 'Installed. MIMIC restarts, the page reloads by itself…';
  reloadWhenBack();
}

// After the restart: wait until MIMIC answers again, then load the page fresh.
function reloadWhenBack() {
  const startedMs = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - startedMs < SETTINGS.update.restartWaitMs) return;  // still restarting
    getJson('/status', SETTINGS.network.statusTimeoutMs)
      .then(() => { clearInterval(timer); location.reload(); })
      .catch(() => {});
  }, SETTINGS.update.pollMs);
}

function setUpFirmwareUpdate() {
  const input = byId('updateFileInput');
  byId('updateSection').ontoggle = () => {
    if (byId('updateSection').open) showInstalledVersions();
  };
  input.onchange = () => { byId('updateButton').disabled = !input.files.length; };
  byId('updateButton').onclick = startFirmwareUpdate;
}

// =====================================================================================
// 14. Start
// =====================================================================================

fillChoiceLists();
setUpPageMode();
setUpPlayerControls();
setUpLight();
setUpSongs();
setUpPlaylists();
setUpSound();
setUpMotorTest();
setUpSettings();
setUpFirmwareUpdate();

refreshStatus();
loadSongs();      // loads the playlists too once the songs are in
loadSound();
loadMotorAvoid();
setInterval(refreshStatus, SETTINGS.status.refreshEveryMs);
setInterval(showLive, 1000);  // counts the seconds while the player doesn't answer
