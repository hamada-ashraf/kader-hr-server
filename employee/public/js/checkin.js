/* شاشة تسجيل الحضور — الموقع من المتصفح، الصورة من الكاميرا،
   والوقت والحساب كله على السيرفر. */
(() => {
  const K = window.KDR;
  const $ = id => document.getElementById(id);

  /* نفس الشاشة بتشتغل للتسجيل والانصراف — اللي بيتغيّر: النص والعنوان اللي بنادي عليه */
  const MODE = K.mode === 'out' ? 'out' : 'in';
  const TXT = MODE === 'out'
    ? { confirm: 'تأكيد الانصراف', done: 'تم تسجيل انصرافك', endpoint: '/api/checkout', already: 'already_checked_out' }
    : { confirm: 'تأكيد الحضور', done: 'تم تسجيل حضورك', endpoint: '/api/checkin', already: 'already_checked_in' };

  const video = $('video');
  const ph = $('ph');
  const guide = $('guide');
  const shotL = $('shotL');
  const pill = $('pill');
  const acc = $('acc');
  const confirmBtn = $('confirm');
  const permNote = $('permNote');

  let position = null;       // { lat, lng, accuracy }
  let stream = null;
  let cameraReady = false;

  /* ---------- الخريطة ---------- */
  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([K.branch.lat, K.branch.lng], 16);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  }).addTo(map);
  L.circle([K.branch.lat, K.branch.lng], {
    radius: K.branch.radius,
    color: '#7f978f', weight: 2, dashArray: '7 7',
    fillColor: '#1c5b46', fillOpacity: 0.07
  }).addTo(map);
  const branchIcon = L.divIcon({
    className: 'ck-branch',
    html: '<span class="ck-branch-dot"></span><span class="ck-branch-lbl">' + K.branch.name.replace(' — ', ' · ') + '</span>',
    iconSize: [110, 34], iconAnchor: [55, 17]
  });
  L.marker([K.branch.lat, K.branch.lng], { icon: branchIcon, interactive: false }).addTo(map);
  const meIcon = L.divIcon({ className: 'ck-me-mark', html: '<span></span>', iconSize: [14, 14], iconAnchor: [7, 7] });
  let meMarker = null;

  function metres(aLat, aLng, bLat, bLng) {
    const R = 6371000, toR = x => x * Math.PI / 180;
    const dLat = toR(bLat - aLat), dLng = toR(bLng - aLng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(aLat)) * Math.cos(toR(bLat)) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(h)));
  }

  function paintLocation() {
    if (!position) return;
    const d = metres(position.lat, position.lng, K.branch.lat, K.branch.lng);
    const inside = d <= K.branch.radius;
    pill.className = 'ck-pill ' + (inside ? 'ok' : 'out');
    pill.textContent = inside ? 'داخل نطاق الفرع — ' + d + ' م' : 'خارج نطاق الفرع — ' + d + ' م';
    acc.className = 'ck-acc' + (position.accuracy > 75 ? ' warn' : '');
    acc.textContent = 'الدقة: ±' + Math.round(position.accuracy) + ' م';

    if (!meMarker) {
      meMarker = L.marker([position.lat, position.lng], { icon: meIcon, interactive: false }).addTo(map);
    } else {
      meMarker.setLatLng([position.lat, position.lng]);
    }
    map.fitBounds(L.latLngBounds([[K.branch.lat, K.branch.lng], [position.lat, position.lng]]).pad(0.6), { maxZoom: 17 });
    ready();
  }

  function ready() {
    const ok = !!position && cameraReady;
    confirmBtn.disabled = !ok;
    confirmBtn.textContent = ok ? TXT.confirm : (position ? 'بنشغّل الكاميرا…' : 'بنحدّد موقعك…');
  }

  /* ---------- الموقع ---------- */
  if (!navigator.geolocation) {
    pill.className = 'ck-pill out'; pill.textContent = 'المتصفح لا يدعم تحديد الموقع';
  } else {
    navigator.geolocation.watchPosition(
      p => {
        position = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy };
        paintLocation();
      },
      err => {
        pill.className = 'ck-pill out';
        pill.textContent = err.code === 1 ? 'إذن الموقع مقفول' : 'تعذّر تحديد الموقع';
        if (err.code === 1) permNote.style.display = 'block';
        ready();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  /* ---------- الكاميرا ---------- */
  async function startCamera() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      cameraReady = true;
      ph.style.display = 'none';
      guide.style.display = 'block';
      shotL.textContent = 'الكاميرا شغالة';
      ready();
    } catch (e) {
      cameraReady = false;
      shotL.textContent = 'الكاميرا غير متاحة';
      ph.style.display = 'grid';
      guide.style.display = 'none';
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'الكاميرا مطلوبة للتسجيل';
    }
  }
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) startCamera();
  else { shotL.textContent = 'المتصفح لا يدعم الكاميرا'; }

  function grabFrame() {
    const w = 720;
    const ratio = video.videoHeight / video.videoWidth || 0.75;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = Math.round(w * ratio);
    const ctx = canvas.getContext('2d');
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1); // نفس اتجاه المعاينة
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.82);
  }

  /* ---------- التأكيد ---------- */
  confirmBtn.addEventListener('click', async () => {
    if (!position || !cameraReady) return;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'بنسجّل على السيرفر…';
    try {
      const photo = grabFrame();
      const res = await fetch(TXT.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-kdr-request': '1' },
        body: JSON.stringify({
          lat: position.lat, lng: position.lng, accuracy: position.accuracy, photo
        })
      });
      const data = await res.json();
      if (!res.ok && data.error !== TXT.already) throw new Error(data.message || 'التسجيل لم ينجح');
      showDone(data.record || {});
    } catch (e) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = TXT.confirm;
      alert(e.message || 'التسجيل لم ينجح — جرّب تاني');
    }
  });

  function showDone(rec) {
    const rows = MODE === 'out' ? `
          <div><span>الوقت (ساعة السيرفر)</span><b>${rec.time || '—'}</b></div>
          <div><span>المكان</span><b>${rec.inside ? 'داخل النطاق' : 'خارج النطاق'} · ${rec.distance != null ? rec.distance + ' م' : '—'}</b></div>
          <div><span>مدة الشغل</span><b>${rec.workedMin != null ? Math.floor(rec.workedMin / 60) + ' س ' + (rec.workedMin % 60) + ' د' : '—'}</b></div>
          <div><span>الإضافي بعد الوردية</span><b>${rec.overtimeMin ? rec.overtimeMin + ' دقيقة' : 'لا يوجد'}</b></div>
          <div><span>بصمة الصورة</span><b style="font-size:9px;direction:ltr">${(rec.sha256 || '').slice(0, 16)}…</b></div>` : `
          <div><span>الوقت (ساعة السيرفر)</span><b>${rec.time || '—'}</b></div>
          <div><span>المكان</span><b>${rec.inside ? 'داخل النطاق' : 'خارج النطاق'} · ${rec.distance != null ? rec.distance + ' م' : '—'}</b></div>
          <div><span>التأخير</span><b>${rec.lateMin ? rec.lateMin + ' دقيقة' : 'لا يوجد'}</b></div>
          <div><span>بصمة الصورة</span><b style="font-size:9px;direction:ltr">${(rec.sha256 || '').slice(0, 16)}…</b></div>`;
    const wrap = document.createElement('div');
    wrap.className = 'ck-sheet-wrap';
    wrap.innerHTML = `
      <div class="ck-sheet">
        <div class="ck-done-check">✓</div>
        <div class="ck-sheet-t">${TXT.done}</div>
        <div class="ck-sheet-s">السجل محفوظ على سيرفر الشركة</div>
        <div class="ck-sheet-rows">${rows}
        </div>
        <button class="ck-confirm sm" id="doneBtn">تمام</button>
      </div>`;
    document.body.appendChild(wrap);
    document.getElementById('doneBtn').addEventListener('click', () => location.reload());
  }
})();
