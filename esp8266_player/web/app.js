// Music Player page logic: now playing + queue, songs, playlists, sound style, motor test, settings.
// Talks to the ESP8266's HTTP API (see esp8266_player/src/web/WebPortal.cpp). The Convert MIDI
// card is in convert.js, the MIDI -> .stepper conversion in converter.js.
'use strict';

// =====================================================================================
// Shared helpers
// =====================================================================================

const byId = id => document.getElementById(id);

// The scripts are loaded in order by the loader at the end of index.html (with retries), so
// SETTINGS (settings.js), StepperConverter (converter.js) and openConverter (convert.js) exist.

// Timings, page sizes and drop-down choices live in settings.js (SETTINGS).
// The player's Wi-Fi can be weak: every request has a timeout, so a lost answer never
// leaves the page waiting forever.
const LIST_TIMEOUT_MS = SETTINGS.network.listTimeoutMs;
const RETRY_DELAY_MS = SETTINGS.network.retryDelayMs;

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

// POST /api/<path>?<params>. An optional note is shown in the status line at once.
// The player answers an empty body on success, or an error text; any text is shown.
function callApi(path, params, note, timeoutMs) {
  if (note) byId('playerState').textContent = note;
  const query = params ? '?' + new URLSearchParams(params) : '';
  return request('/api/' + path + query, { method: 'POST' }, timeoutMs)
    .then(response => response.text().then(text => {
      if (!response.ok || text) showToast(text);
      refreshStatusSoon();
    }))
    .catch(() => {
      showToast('No answer from the player, trying again…');
      refreshStatusSoon();
    });
}

function showToast(text) {
  const toast = byId('toast');
  toast.textContent = text;
  toast.style.opacity = 1;
  clearTimeout(toast.hideTimer);
  toast.hideTimer = setTimeout(() => { toast.style.opacity = 0; }, SETTINGS.toastMs);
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

function makeButton(text, className, onClick) {
  const button = document.createElement('button');
  button.textContent = text;
  if (className) button.className = className;
  button.onclick = onClick;
  return button;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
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

// Shows a muted message in an empty list box, or clears it for items.
function resetListBox(box, emptyMessage) {
  box.textContent = '';
  box.className = emptyMessage ? 'muted' : '';
  if (emptyMessage) box.textContent = emptyMessage;
}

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

// =====================================================================================
// Now playing, transport buttons, play queue (polls /status every second)
// =====================================================================================

let playerStatus = {};          // last /status answer
let statusRequestBusy = false;  // one /status request at a time on a slow link
let lastWifiState = null;       // to open the Wi-Fi section only when the connection is lost

// After a button press the player needs a moment: check the result quickly a few times
// instead of waiting for the next 1 s poll.
function refreshStatusSoon() {
  SETTINGS.status.refreshAfterButtonMs.forEach(delay => setTimeout(refreshStatus, delay));
}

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

// Live indicator: the dots blink green on every fresh /status answer. After LIVE_STALE_MS
// without one they turn red and count the seconds, so it is always clear whether the page is
// up to date, without reloading it.
const LIVE_STALE_MS = 4000;
let lastStatusMs = 0;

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
  const stale = lastStatusMs > 0 && age > LIVE_STALE_MS;
  document.querySelectorAll('.live-dot').forEach(dot => {
    dot.classList.toggle('ok', lastStatusMs > 0 && !stale);
    dot.classList.toggle('stale', stale);
  });
  byId('liveIndicator').classList.toggle('bad', stale);
  byId('liveText').textContent = !lastStatusMs ? 'connecting…'
    : stale ? 'no answer for ' + Math.round(age / 1000) + ' s' : 'live' + temperatureText();
}

// Temperature sensors on the GT2560 (driver heatsink / motors): " · 34 °C", several as
// " · 34 · 41 °C". Empty sockets are left out.
function temperatureText() {
  const temps = (playerStatus.temps || []).filter(t => t !== null);
  return temps.length ? ' · ' + temps.map(t => Math.round(t)).join(' · ') + ' °C' : '';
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
  // Do not overwrite a dropdown the user is choosing in right now.
  if (document.activeElement !== byId('repeatMode')) {
    byId('repeatMode').value = queue.repeat || 'off';
  }
  if (document.activeElement !== byId('restBetweenSongs')) {
    byId('restBetweenSongs').value = String(queue.rest != null ? queue.rest : 2);
  }
}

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
  const temps = (status.temps || []).filter(t => t !== null);
  byId('temperatureStatus').textContent = temps.length
    ? temps.map(t => Math.round(t) + ' °C').join(' · ') : 'no sensor';
  // Not connected: open the Wi-Fi settings, but only on first load or when the connection was
  // just lost, so the user can still close them. They are in Advanced mode, so the page shows
  // it (without remembering it): the first-time setup needs them.
  if (!connected && (lastWifiState === null || lastWifiState === 'CONNECTED')) {
    setPageMode(true, false);
    byId('wifiSection').open = true;
  }
  lastWifiState = status.wifi;
}

// ---------------------------------------------------------------- Basic / Advanced mode
// Basic = listening (songs, playlists, playing, light); Advanced adds sound styles, the motor
// test, adding songs and the full settings. Remembered in this browser.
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

function togglePause() {
  if (playerStatus.paused) callApi('resume', null, 'Resuming…');
  else callApi('pause', null, 'Pausing…');
}

function testMotor(motor) {
  callApi('test', { motor }, motor === 'all' ? 'Testing all motors…' : 'Testing motor ' + motor + '…');
}

// ---------------------------------------------------------------- note tester
// One note on one motor for 1-3 s, to find the notes that make the guitar rattle. A marked note
// goes onto that motor's avoid list on MIMIC (see "Notes each motor avoids" below).

const MOTOR_NAMES = ['X', 'Y', 'Z', 'E0', 'E1'];
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// 45 -> "A2", with the pitch: "A2 · 110 Hz"
const noteName = note => NOTE_NAMES[note % 12] + (Math.floor(note / 12) - 1);
const noteLabel = note => noteName(note) + ' · ' + Math.round(440 * Math.pow(2, (note - 69) / 12)) + ' Hz';
const motorLabel = motor => motor === 'all' ? 'all motors' : motor + ' · ' + MOTOR_NAMES[motor];

// ---------------------------------------------------------------- notes each motor avoids
// GET /api/motors: { enabled, motors: [{ name, avoid: "41,44-45" }] }. Kept as sets per motor.

let motorAvoid = null;  // { enabled, sets: [Set of notes per motor] }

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
      const box = byId('motorAvoidLists');
      box.textContent = '';
      answer.motors.forEach((motor, index) => {
        const label = document.createElement('label');
        label.htmlFor = 'motorAvoid' + index;
        const names = [...motorAvoid.sets[index]].map(noteName);
        label.textContent = motorLabel(index) + (names.length ? ' (' + names.length + ' notes)' : '');
        const input = document.createElement('input');
        input.id = 'motorAvoid' + index;
        input.value = motor.avoid.replace(/,/g, ', ');
        input.placeholder = 'plays every note';
        input.title = names.join(' ');
        const less = document.createElement('label');
        less.className = 'check';
        const lessBox = document.createElement('input');
        lessBox.type = 'checkbox';
        lessBox.id = 'motorLess' + index;
        lessBox.checked = motor.less;
        less.append(lessBox, ' Use only when the other motors are busy');
        box.append(label, input, less);
      });
      showMarkedNotes();
    })
    .catch(() => setTimeout(loadMotorAvoid, RETRY_DELAY_MS));
}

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
  request('/api/motors?' + new URLSearchParams(params), { method: 'POST' })
    .then(response => response.text().then(text => {
      showToast(response.ok ? 'Saved: from the next song' : text);
      loadMotorAvoid();
    }))
    .catch(() => showToast('No answer from the player'));
}

function setUpMotorAvoid() {
  byId('motorAvoidSave').onclick = saveMotorAvoid;
  byId('motorAvoidOn').onchange = saveMotorAvoid;
  byId('motorAvoidDefaults').onclick = () => {
    if (!confirm('Replace the lists with this guitar\'s defaults (from the firmware)?')) return;
    request('/api/motors?defaults=1', { method: 'POST' })
      .then(() => { showToast('Defaults restored'); loadMotorAvoid(); })
      .catch(() => showToast('No answer from the player'));
  };
}

function setUpNoteTester() {
  const tester = SETTINGS.tester;
  const motor = byId('testerMotor');
  ['0', '1', '2', '3', '4', 'all'].forEach(value => motor.add(new Option(motorLabel(value === 'all' ? 'all' : Number(value)), value)));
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
  note.onchange = motor.onchange = showMarkedNotes;
  showMarkedNotes();
}

function playTesterNote() {
  const motor = byId('testerMotor').value;
  const note = Number(byId('testerNote').value);
  const ms = byId('testerLength').value;
  const params = { motor, note, ms };
  if (motor === 'all') params.together = 1;  // every motor at once (the Motor test's "All" plays them in turn)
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

// Puts the note on (or takes it off) the avoid list of the chosen motor(s), on MIMIC.
function toggleMarkedNote() {
  if (!motorAvoid) return;
  const note = Number(byId('testerNote').value);
  const avoid = currentNoteMarked() ? 0 : 1;
  Promise.all(testerMotors().map(motor =>
    request('/api/motors-mark?' + new URLSearchParams({ motor: MOTOR_NAMES[motor], note, avoid }), { method: 'POST' })))
    .then(() => {
      showToast(noteName(note) + (avoid ? ' marked: songs play it on another motor' : ' unmarked'));
      loadMotorAvoid();
    })
    .catch(() => showToast('No answer from the player'));
}

function showMarkedNotes() {
  byId('testerMark').textContent = currentNoteMarked() ? 'Unmark' : 'Mark as rattling';
}

// Seek: drag the position bar, or jump 10 s back/forward. MIMIC restarts the song at that point.
let seekDragging = false;

function seekTo(ms) {
  if (playerStatus.mode !== 'song' || !playerStatus.len) return;
  ms = Math.max(0, Math.min(playerStatus.len - 1000, Math.round(ms)));
  playerStatus.t = ms;  // shown right away; the next status confirms it
  byId('timeElapsed').textContent = formatTime(ms);
  byId('seekBar').value = Math.round(1000 * ms / playerStatus.len);
  callApi('seek', { ms: ms }, 'Jumping to ' + formatTime(ms) + '…');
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
  document.querySelectorAll('[data-motor]').forEach(button => {
    button.onclick = () => testMotor(button.dataset.motor);
  });
  setUpNoteTester();
  byId('lightButton').onclick = toggleLight;
}

// Guitar light (12 V strip on the GT2560's FAN output). The player saves the setting, so it is
// the same after a power cut.
// The page shows a change at once and ignores the player's status for a moment, so a status
// that was already on its way doesn't flip the button back.
const LIGHT_HOLD_MS = 2000;
let lightShown = null;
let lightHoldUntil = 0;

function toggleLight() {
  if (lightShown === null) return;  // no status from the player yet
  lightShown = !lightShown;
  lightHoldUntil = Date.now() + LIGHT_HOLD_MS;
  drawLight();
  callApi('light', { on: lightShown ? 1 : 0 }, null);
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

// =====================================================================================
// Songs: list with search and "Show more", play / rename / delete, upload
// =====================================================================================

const SONGS_PER_PAGE = SETTINGS.songs.perPage;
let allSongs = [];                  // [{ name, len, notes, bytes }] from /api/songs
let songsShown = SONGS_PER_PAGE;    // grows with "Show more", back to one page on a new search

function loadSongs() {
  getJson('/api/songs', LIST_TIMEOUT_MS)
    .then(answer => {
      allSongs = answer.songs;
      renderSongs();
      if (playlistBeingEdited) renderPlaylistEditor();  // "(missing)" marks and the song dropdown
      loadPlaylists();
      byId('storageUsed').textContent = formatSize(answer.used) + ' of ' + formatSize(answer.total) + ' used';
    })
    .catch(error => {
      // Say why instead of showing "Loading…" forever, then try again.
      console.error('loading the song list failed:', error);
      if (!allSongs.length) resetListBox(byId('songList'), describeLoadError(error) + ' Trying again…');
      setTimeout(loadSongs, RETRY_DELAY_MS);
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
      makeButton('✎', 'ghost advanced-only', () => renameSong(song.name)),
      makeButton('✕', 'danger advanced-only', () => deleteSong(song.name)),
    ]));
  }
  const hiddenCount = found.length - songsShown;
  const moreButton = byId('showMoreSongsButton');
  moreButton.hidden = hiddenCount <= 0;
  moreButton.textContent = 'Show more (' + hiddenCount + ' more)';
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

// The player answers /api/demos at once and writes the ~120 KB of songs right after, so the
// list is reloaded a little later (song requests wait until the writing is done).
function restoreDemoSongs(event) {
  event.preventDefault();
  if (confirm('Copy the built-in songs back? Songs with the same names are replaced.')) {
    callApi('demos').then(() => setTimeout(loadSongs, SETTINGS.songs.reloadAfterDemosMs));
  }
}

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

// One song to the player. XMLHttpRequest instead of fetch because only it reports upload
// progress. Resolves when done, whether it worked or not (the toast says which).
function uploadSong(upload, label) {
  return new Promise(resolve => {
    const form = new FormData();
    form.append('file', upload.blob, upload.name + '.stepper');
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?name=' + encodeURIComponent(upload.name));
    xhr.setRequestHeader('X-MIMIC', '1');
    xhr.timeout = SETTINGS.network.uploadTimeoutMs;
    byId('uploadBar').hidden = false;
    byId('uploadProgress').style.width = '0';
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) byId('uploadProgress').style.width = (100 * event.loaded / event.total) + '%';
    };
    xhr.onload = () => {
      if (xhr.status === 200) showToast('Added "' + upload.name + '"' + upload.info);
      else showToast('"' + upload.name + '": ' + xhr.responseText);
      resolve();
    };
    xhr.onerror = xhr.ontimeout = () => {
      showToast('"' + upload.name + '": upload failed');
      resolve();
    };
    showToast('Uploading "' + upload.name + '"' + upload.info + '… ' + label);
    xhr.send(form);
  });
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
// Playlists: list, play, shuffle, delete, and an editor for an ordered song list
// =====================================================================================

let playlistBeingEdited = null;  // { originalName ('' for a new one), songs: [names] } or null

function loadPlaylists() {
  getJson('/api/playlists', LIST_TIMEOUT_MS)
    .then(answer => renderPlaylists(answer.playlists))
    .catch(() => setTimeout(loadPlaylists, RETRY_DELAY_MS));
}

function renderPlaylists(playlists) {
  const box = byId('playlistList');
  resetListBox(box, playlists.length ? null : 'No playlists yet.');
  for (const playlist of playlists) {
    const count = playlist.songs.length + ' song' + (playlist.songs.length === 1 ? '' : 's');
    const shuffleButton = makeButton('🔀', 'ghost',
      () => callApi('queue', { source: 'playlist', name: playlist.name, shuffle: 1 }, 'Shuffling…'));
    shuffleButton.title = 'Shuffle';
    box.appendChild(makeListItem(playlist.name, count, [
      makeButton('Play', '', () => callApi('queue', { source: 'playlist', name: playlist.name }, 'Starting…')),
      shuffleButton,
      makeButton('✎', 'ghost', () => openPlaylistEditor(playlist)),
      makeButton('✕', 'danger', () => deletePlaylist(playlist.name)),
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
    const item = makeElement('div', 'list-item');
    const label = makeElement('div', '', (i + 1) + '. ' + name);
    if (!songNames.includes(name)) {  // deleted or renamed since the playlist was saved
      label.className = 'muted';
      label.textContent += ' (missing)';
    }
    const moveBy = offset => {
      [songs[i], songs[i + offset]] = [songs[i + offset], songs[i]];
      renderPlaylistEditor();
    };
    const upButton = makeButton('↑', 'ghost', () => moveBy(-1));
    const downButton = makeButton('↓', 'ghost', () => moveBy(1));
    upButton.disabled = i === 0;
    downButton.disabled = i === songs.length - 1;
    const removeButton = makeButton('✕', 'danger', () => {
      songs.splice(i, 1);
      renderPlaylistEditor();
    });
    const actions = makeElement('div', 'item-actions');
    actions.append(upButton, downButton, removeButton);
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
    const response = await request('/api/playlist', { method: 'POST', body }, LIST_TIMEOUT_MS);
    const text = await response.text();
    if (!response.ok) {
      showToast(text);
      return;
    }
    if (originalName && originalName !== name) {
      await request('/api/playlist-delete?name=' + encodeURIComponent(originalName), { method: 'POST' });
    }
    showToast('Saved "' + name + '"');
    closePlaylistEditor();
    loadPlaylists();
  } catch (error) {
    showToast('No answer from the player');
  }
}

function setUpPlaylists() {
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
// Sound style: preset buttons + fine-tune dropdowns, all from /api/sound
// =====================================================================================

let soundSettings = null;  // last /api/sound answer: { style, styles: [{id, name, desc}], s: {key: value} }

function loadSound() {
  getJson('/api/sound', LIST_TIMEOUT_MS)
    .then(answer => {
      soundSettings = answer;
      renderSoundStyles(answer);
      document.querySelectorAll('[data-sound-key]').forEach(select => {
        select.value = String(answer.s[select.dataset.soundKey]);
      });
    })
    .catch(() => setTimeout(loadSound, RETRY_DELAY_MS));
}

function renderSoundStyles(answer) {
  const box = byId('soundStyles');
  box.textContent = '';
  for (const style of answer.styles) {
    const button = makeButton(style.name, style.id === answer.style ? 'selected' : '', () => chooseStyle(style));
    button.title = style.desc;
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
  markSelectedStyle(style.id);  // at once, before the player answers
  request('/api/sound?style=' + style.id, { method: 'POST' })
    .then(() => {
      showToast('Style: ' + style.name + ' (from the next note)');
      loadSound();
    })
    .catch(() => showToast('No answer from the player'));
}

function markSelectedStyle(id) {
  document.querySelectorAll('#soundStyles button').forEach(button => {
    const isChosen = soundSettings && soundSettings.styles.some(style => style.id === id && style.name === button.textContent);
    button.classList.toggle('selected', isChosen);
  });
}

function setUpSound() {
  document.querySelectorAll('[data-sound-key]').forEach(select => {
    select.onchange = () => {
      request('/api/sound?key=' + select.dataset.soundKey + '&value=' + select.value, { method: 'POST' })
        .then(response => response.text().then(text => {
          if (!response.ok) showToast(text);
          loadSound();
        }))
        .catch(() => showToast('No answer from the player'));
    };
  });
}

// =====================================================================================
// Settings: Wi-Fi networks, about this player, restart, factory reset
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
    .catch(() => setTimeout(scanNetworks, RETRY_DELAY_MS));
}

// /api/info fills both the saved networks list and the "About this player" table.
function loadPlayerInfo() {
  getJson('/api/info', LIST_TIMEOUT_MS)
    .then(info => {
      renderSavedNetworks(info.networks);
      renderAbout(info);
    })
    .catch(() => setTimeout(loadPlayerInfo, RETRY_DELAY_MS));
}

function renderSavedNetworks(networks) {
  const box = byId('savedNetworks');
  resetListBox(box, networks.length ? null : 'No saved networks.');
  for (const network of networks) {
    const item = makeElement('div', 'list-item');
    const name = makeElement('div', network.current ? 'ok' : '', network.ssid + (network.current ? ' · connected' : ''));
    item.append(name, makeButton('✕', 'danger', () => removeNetwork(network)));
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
  request('/save', { method: 'POST', body }, LIST_TIMEOUT_MS)
    .then(response => response.text())
    .then(showToast)
    .then(() => setTimeout(loadPlayerInfo, SETTINGS.wifi.reloadAfterSaveMs))
    .catch(() => showToast('Saved. If this page stops updating, read the new address on the display.'));
}

function forgetAllNetworks() {
  if (!confirm('Forget ALL saved Wi-Fi networks and open the setup hotspot?')) return;
  request('/forget', { method: 'POST' })
    .then(response => response.text())
    .then(showToast)
    .catch(() => showToast('No answer from the player'));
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
  byId('restartButton').onclick = () => {
    if (confirm('Restart the player? The music stops.')) callApi('restart');
  };
  byId('factoryResetButton').onclick = factoryReset;
  setUpFirmwareUpdate();
}

// Firmware update: the .bin (from tools/build_update.ps1) goes to /api/update, MIMIC restarts
// into it, and the page reloads itself once MIMIC answers again, so the new page loads too.
function setUpFirmwareUpdate() {
  const input = byId('updateFileInput');
  const button = byId('updateButton');
  byId('updateSection').ontoggle = () => {
    if (!byId('updateSection').open) return;
    getJson('/api/info', SETTINGS.network.listTimeoutMs)
      .then(info => { byId('updateInfo').textContent = 'Installed: Wi-Fi board ' + info.fw + ' · motor board ' + (info.gtver || '?'); })
      .catch(() => { byId('updateInfo').textContent = ''; });
  };
  input.onchange = () => { button.disabled = !input.files.length; };
  button.onclick = () => {
    const file = input.files[0];
    if (!file) return;
    if (!/\.bin$/i.test(file.name)) {
      showToast('Choose the firmware file (.bin)');
      return;
    }
    if (!confirm('Install "' + file.name + '"? MIMIC restarts afterwards. Songs and settings are kept.')) return;
    uploadFirmware(file);
  };
}

function uploadFirmware(file) {
  const button = byId('updateButton');
  const failed = message => {
    showToast(message);
    button.disabled = false;
    byId('updateBar').hidden = true;
  };
  button.disabled = true;
  const form = new FormData();
  form.append('firmware', file, file.name);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/update?size=' + file.size);  // MIMIC installs it only when all of it arrived
  xhr.setRequestHeader('X-MIMIC', '1');
  xhr.timeout = SETTINGS.network.updateTimeoutMs;
  byId('updateBar').hidden = false;
  byId('updateProgress').style.width = '0';
  byId('updateNote').textContent = 'Uploading… keep this page open';
  xhr.upload.onprogress = event => {
    if (event.lengthComputable) byId('updateProgress').style.width = (100 * event.loaded / event.total) + '%';
  };
  xhr.onload = () => {
    if (xhr.status !== 200) {
      byId('updateNote').textContent = '';
      return failed(xhr.responseText || 'Update failed');
    }
    byId('updateNote').textContent = 'Installed. MIMIC restarts, the page reloads by itself…';
    reloadWhenBack();
  };
  xhr.onerror = xhr.ontimeout = () => {
    byId('updateNote').textContent = '';
    failed('The upload broke off. The old version is still running.');
  };
  xhr.send(form);
}

// After the restart: wait until MIMIC answers again, then load the page fresh.
function reloadWhenBack() {
  const startedMs = Date.now();
  const timer = setInterval(() => {
    if (Date.now() - startedMs < 5000) return;  // still restarting
    getJson('/status', SETTINGS.network.statusTimeoutMs)
      .then(() => { clearInterval(timer); location.reload(); })
      .catch(() => {});
  }, 1500);
}

// =====================================================================================
// Start
// =====================================================================================

// Drop-down lists marked data-choices="<name>" get their options from SETTINGS.choices.<name>.
function fillChoiceLists() {
  document.querySelectorAll('select[data-choices]').forEach(select => {
    const choices = SETTINGS.choices[select.dataset.choices];
    if (!choices) throw new Error('settings.js has no choices.' + select.dataset.choices);
    choices.forEach(choice => {
      const option = document.createElement('option');
      option.value = choice.value;
      option.textContent = choice.text;
      option.selected = Boolean(choice.selected);
      select.appendChild(option);
    });
  });
}

fillChoiceLists();
setUpPageMode();
setUpPlayerControls();
setUpSongs();
setUpPlaylists();
setUpSound();
setUpMotorAvoid();
setUpSettings();

refreshStatus();
loadSongs();      // loads the playlists too once the songs are in
loadSound();
loadMotorAvoid();
setInterval(refreshStatus, SETTINGS.status.refreshEveryMs);
setInterval(showLive, 1000);  // counts the seconds while the player doesn't answer
