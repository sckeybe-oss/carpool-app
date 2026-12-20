import React, { useState, useEffect, useMemo, useRef, useCallback, memo } from 'react';
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  signInWithCustomToken,
  onAuthStateChanged
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  collection,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  documentId,
  writeBatch,
  runTransaction
} from 'firebase/firestore';
import {
  Car, Users, ChevronLeft, ChevronRight, Plus, Trash2, Edit3, Check, X,
  MessageSquare, Clock, MapPin, Smartphone, AlertCircle, UserCheck, UserX,
  Palmtree, Send, Share2, ShieldAlert, RefreshCw, Lock, KeyRound, LogOut,
  ShieldCheck, Settings
} from 'lucide-react';

// ==========================================
// 1. Firebase 초기화
// ==========================================
const CUSTOM_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDxY0O9TxJXDmkyDNXLL265Zi3gnbeqhks",
  authDomain: "our-carpool.firebaseapp.com",
  projectId: "our-carpool",
  storageBucket: "our-carpool.firebasestorage.app",
  messagingSenderId: "1011324657517",
  appId: "1:1011324657517:web:e88c426f58458193c74464",
  measurementId: "G-H1EB5X05M0"
};

const firebaseConfig =
  typeof __firebase_config !== 'undefined' && __firebase_config
    ? JSON.parse(__firebase_config)
    : CUSTOM_FIREBASE_CONFIG;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'carpool-shared-app';
const DEFAULT_USER_PIN = '24175';
const ADMIN_PIN = 'sg9581!!car';

// 경로 헬퍼 (반복 제거)
const colRef = (name) => collection(db, 'artifacts', appId, 'public', 'data', name);
const docRef = (name, id) => doc(db, 'artifacts', appId, 'public', 'data', name, id);

// ==========================================
// 2. 날짜 / 시간 유틸리티
// ==========================================
const DAY_NAMES = ['월', '화', '수', '목', '금', '토', '일'];

const getMondayOfWeek = (date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay();
  d.setDate(d.getDate() - (day === 0 ? 6 : day - 1));
  return d;
};

const formatDateKey = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatShortDate = (date) => `${date.getMonth() + 1}/${date.getDate()}`;

const buildWeek = (monday, monthIndex, todayKey) => {
  const weekKey = formatDateKey(monday);
  const days = DAY_NAMES.map((dayName, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const dateKey = formatDateKey(d);
    return {
      date: d,
      dateKey,
      dayOfMonth: d.getDate(),
      monthIndex: d.getMonth(),
      isCurrentMonth: d.getMonth() === monthIndex,
      dayName,
      displayDate: formatShortDate(d),
      isToday: dateKey === todayKey,
      weekKey
    };
  });
  return {
    weekKey,
    monday: new Date(monday),
    rangeLabel: `${formatShortDate(monday)}~${formatShortDate(days[4].date)}`,
    days
  };
};

const getMonthCalendarWeeks = (year, monthIndex, todayKey) => {
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0);
  let monday = getMondayOfWeek(new Date(year, monthIndex, 1));
  const weeks = [];
  while (monday <= lastDayOfMonth) {
    weeks.push(buildWeek(monday, monthIndex, todayKey));
    monday = new Date(monday);
    monday.setDate(monday.getDate() + 7);
  }
  return weeks;
};

// ---- 시간 (저장 형식: "오전 07:40" / "오후 06:10", 12시간제) ----
const MINUTE_OPTIONS = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];
const HOUR_DIAL = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];

const closestMinute = (raw) =>
  MINUTE_OPTIONS.reduce((prev, curr) =>
    Math.abs(parseInt(curr, 10) - raw) < Math.abs(parseInt(prev, 10) - raw) ? curr : prev
  );

const to12 = (hour24) => ({
  period: hour24 < 12 ? '오전' : '오후',
  h12: hour24 % 12 === 0 ? 12 : hour24 % 12
});

const from12 = (period, h12) => (period === '오전' ? h12 % 12 : (h12 % 12) + 12);

const formatTime = (hour24, minute) => {
  const { period, h12 } = to12(hour24);
  return `${period} ${String(h12).padStart(2, '0')}:${minute}`;
};

// 기존 데이터("오후 19:40" 같은 24시간 표기)도 그대로 읽을 수 있음
const parseTime = (rawTime) => {
  const fallback = { hour24: 7, minute: '40' };
  const str = (rawTime || '').trim();
  if (!str) return fallback;

  const isAm = str.includes('오전') || /am/i.test(str);
  const isPm = str.includes('오후') || /pm/i.test(str);

  let h;
  let m;
  const match = str.match(/(\d{1,2})\s*:\s*(\d{1,2})/);
  if (match) {
    h = parseInt(match[1], 10);
    m = parseInt(match[2], 10);
  } else {
    const digits = str.replace(/\D/g, '');
    if (digits.length < 3) return fallback;
    h = parseInt(digits.slice(0, digits.length - 2), 10);
    m = parseInt(digits.slice(-2), 10);
  }
  if (h > 23) h = 23;
  if (isPm && h < 12) h += 12;
  if (isAm && h === 12) h = 0;
  return { hour24: h, minute: closestMinute(m) };
};

const normalizeStopTime = (rawTime) => {
  const { hour24, minute } = parseTime(rawTime);
  return formatTime(hour24, minute);
};

const formatTimeAgo = (timestamp) => {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`;
};

const STATUS_CONFIG = {
  ride: {
    shortLabel: '탑승',
    pillClass: 'bg-blue-100 text-blue-800 border-blue-300',
    activeBtnClass: 'bg-blue-600 text-white border-blue-600 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50'
  },
  absent: {
    shortLabel: '미탑승',
    pillClass: 'bg-red-100 text-red-800 border-red-300',
    activeBtnClass: 'bg-red-600 text-white border-red-600 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-red-50'
  },
  vacation: {
    shortLabel: '휴가',
    pillClass: 'bg-amber-100 text-amber-900 border-amber-300',
    activeBtnClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
  }
};

// 하루의 운행 상태 분석 (순수 함수)
const analyzeDay = (members, weekDriverId, dayInfo) => {
  const info = dayInfo || {};
  const statuses = info.statuses || {};
  const regularDriver = weekDriverId ? members.find((m) => m.id === weekDriverId) || null : null;
  const regularDriverStatus = regularDriver ? statuses[regularDriver.id] || 'ride' : 'ride';
  const isRegularDriverAbsent = Boolean(regularDriver) && regularDriverStatus !== 'ride';
  const substituteDriver = info.substituteDriverId
    ? members.find((m) => m.id === info.substituteDriverId) || null
    : null;
  const isAllVacation =
    members.length > 0 && members.every((m) => (statuses[m.id] || 'ride') === 'vacation');
  const hasAnyRider = members.some((m) => (statuses[m.id] || 'ride') === 'ride');
  const isDriverMissingAlert =
    isRegularDriverAbsent && !substituteDriver && !isAllVacation && hasAnyRider;
  const activeDriver = substituteDriver || regularDriver;
  const sortedMembers = [...members].sort((a, b) => {
    if (activeDriver && a.id === activeDriver.id) return -1;
    if (activeDriver && b.id === activeDriver.id) return 1;
    return (a.order ?? 0) - (b.order ?? 0);
  });
  return {
    regularDriver,
    substituteDriver,
    isAllVacation,
    isDriverMissingAlert,
    activeDriver,
    sortedMembers,
    statuses,
    note: info.note || ''
  };
};

// 최초 1회 초기 데이터 생성 (트랜잭션 + init 플래그로 중복/부활 방지)
const ensureInitialData = async () => {
  const membersSnap = await getDocs(colRef('carpool_members'));
  const initRef = docRef('carpool_settings', 'init');
  const securityRef = docRef('carpool_settings', 'security');

  await runTransaction(db, async (tx) => {
    const initSnap = await tx.get(initRef);
    if (initSnap.exists()) return;
    const securitySnap = await tx.get(securityRef);

    if (!securitySnap.exists()) {
      tx.set(securityRef, { userPin: DEFAULT_USER_PIN, updatedAt: Date.now() });
    }
    if (membersSnap.empty) {
      const now = Date.now();
      ['김기사', '이대리', '박과장', '최주임'].forEach((name, i) => {
        const id = `m${i + 1}`;
        tx.set(docRef('carpool_members', id), { id, name, order: i + 1, createdAt: now + i });
      });
      tx.set(docRef('carpool_notices', 'notice_welcome'), {
        id: 'notice_welcome',
        author: '김기사',
        content:
          '좌측 [주간 당번] 칸을 눌러 그 주의 운전자를 지정하세요. 당번이 미탑승/휴가일 경우 날짜 칸이 빨간색으로 표시되며 대리기사를 지정하면 정상으로 돌아옵니다!',
        createdAt: now
      });
    }
    tx.set(initRef, { initializedAt: Date.now() });
  });
};

// ==========================================
// 3. 공용 UI 컴포넌트
// ==========================================
function ConfirmDialog({ message, confirmLabel = '확인', onConfirm, onCancel }) {
  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/65 flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="bg-white w-full max-w-xs rounded-3xl p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
      >
        <p className="text-sm font-bold text-slate-800 leading-relaxed whitespace-pre-line">{message}</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm();
              onCancel();
            }}
            className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function PinLockScreen({ pinInput, setPinInput, pinError, clearError, onSubmit }) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 flex items-center justify-center p-4 font-sans">
      <form onSubmit={onSubmit} className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">우리끼리 카풀 매니저</h1>
          <p className="text-xs text-slate-500">멤버 전용 화면입니다. 입장 비밀번호를 입력해 주세요.</p>
        </div>
        <div className="space-y-2">
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                if (pinError) clearError();
              }}
              placeholder="비밀번호 입력"
              autoFocus
              className="w-full pl-10 pr-4 py-3 rounded-2xl bg-slate-50 border border-slate-300 text-center text-base font-extrabold tracking-wider text-slate-900 focus:outline-none focus:border-blue-600"
            />
          </div>
          {pinError && (
            <p className="text-xs font-bold text-red-600 text-center flex items-center justify-center gap-1">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{pinError}</span>
            </p>
          )}
        </div>
        <button
          type="submit"
          className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-extrabold text-sm shadow-md transition-all"
        >
          입장하기
        </button>
      </form>
    </div>
  );
}

// ==========================================
// 3-1. 원형 시계 다이얼 (12시간제 + 오전/오후)
// ==========================================
function TimeWheelPicker({ valueTime, onChangeTime, stopIndex }) {
  const { hour24, minute } = parseTime(valueTime);
  const { period, h12 } = to12(hour24);
  const [step, setStep] = useState('hour');
  const dialRef = useRef(null);
  const draggingRef = useRef(false);

  const dialSize = 216;
  const center = dialSize / 2;
  const labelRadius = 82;
  const handLength = 74;

  const items = step === 'hour' ? HOUR_DIAL : MINUTE_OPTIONS;
  const selectedIndex = step === 'hour' ? h12 % 12 : Math.max(0, MINUTE_OPTIONS.indexOf(minute));
  const angleOf = (idx) => (idx / items.length) * 2 * Math.PI - Math.PI / 2;
  const handEndX = center + handLength * Math.cos(angleOf(selectedIndex));
  const handEndY = center + handLength * Math.sin(angleOf(selectedIndex));
  const accent = step === 'hour' ? '#2563eb' : '#4f46e5';

  const applyIndex = (idx) => {
    if (step === 'hour') {
      const picked = idx === 0 ? 12 : idx;
      onChangeTime(formatTime(from12(period, picked), minute));
    } else {
      onChangeTime(formatTime(hour24, MINUTE_OPTIONS[idx]));
    }
  };

  const changePeriod = (nextPeriod) => {
    onChangeTime(formatTime(from12(nextPeriod, h12), minute));
  };

  const pickIndex = (clientX, clientY) => {
    if (!dialRef.current) return null;
    const rect = dialRef.current.getBoundingClientRect();
    const x = clientX - rect.left - rect.width / 2;
    const y = clientY - rect.top - rect.height / 2;
    if (Math.hypot(x, y) < 14) return null;
    let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    return Math.round(deg / (360 / items.length)) % items.length;
  };

  const handleDown = (e) => {
    draggingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 무시
    }
    const idx = pickIndex(e.clientX, e.clientY);
    if (idx !== null) applyIndex(idx);
  };

  const handleMove = (e) => {
    if (!draggingRef.current) return;
    const idx = pickIndex(e.clientX, e.clientY);
    if (idx !== null) applyIndex(idx);
  };

  const handleUp = (e) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const idx = pickIndex(e.clientX, e.clientY);
    if (idx !== null) applyIndex(idx);
    if (step === 'hour') setStep('minute');
  };

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-col items-center space-y-3 select-none">
      <div className="w-full flex items-center justify-between text-[11px]">
        <span className="font-bold text-slate-600">{stopIndex + 1}차 출발 시간</span>
        <span className="font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
          {step === 'hour' ? '1. 시 선택 → 분 자동이동' : '2. 분 선택'}
        </span>
      </div>

      <div className="flex items-center justify-center gap-2">
        <div className="flex flex-col gap-1">
          {['오전', '오후'].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => changePeriod(p)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold border transition-colors ${
                period === p
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setStep('hour')}
          className={`w-20 h-14 rounded-2xl text-2xl font-extrabold border transition-all ${
            step === 'hour'
              ? 'bg-blue-100 text-blue-900 border-blue-400 ring-2 ring-blue-500/20'
              : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
          }`}
        >
          {String(h12).padStart(2, '0')}
        </button>
        <span className="text-2xl font-extrabold text-slate-700">:</span>
        <button
          type="button"
          onClick={() => setStep('minute')}
          className={`w-20 h-14 rounded-2xl text-2xl font-extrabold border transition-all ${
            step === 'minute'
              ? 'bg-indigo-100 text-indigo-900 border-indigo-400 ring-2 ring-indigo-500/20'
              : 'bg-slate-200/80 text-slate-700 border-slate-300/70'
          }`}
        >
          {minute}
        </button>
      </div>

      <div
        ref={dialRef}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        style={{ width: dialSize, height: dialSize, touchAction: 'none' }}
        className="relative rounded-full bg-blue-50/90 border border-blue-200/90 shadow-inner cursor-pointer"
        role="group"
        aria-label={step === 'hour' ? '시 원형 선택기' : '분 원형 선택기'}
      >
        <svg
          width={dialSize}
          height={dialSize}
          viewBox={`0 0 ${dialSize} ${dialSize}`}
          className="pointer-events-none absolute inset-0 z-10"
        >
          <line x1={center} y1={center} x2={handEndX} y2={handEndY} stroke={accent} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx={center} cy={center} r="4.5" fill={accent} />
        </svg>

        {items.map((label, idx) => {
          const isSelected = idx === selectedIndex;
          const x = center + labelRadius * Math.cos(angleOf(idx));
          const y = center + labelRadius * Math.sin(angleOf(idx));
          return (
            <span
              key={label}
              style={{ left: x, top: y, transform: 'translate(-50%, -50%)' }}
              className={`pointer-events-none absolute z-20 w-8 h-8 rounded-full text-xs flex items-center justify-center transition-all ${
                isSelected
                  ? `${step === 'hour' ? 'bg-blue-600' : 'bg-indigo-600'} text-white font-extrabold shadow-md scale-110`
                  : 'text-slate-700 font-semibold'
              }`}
            >
              {parseInt(label, 10)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ==========================================
// 4. 주간 당번 모달
// ==========================================
const buildWeekFormInitial = (weekInfo, members) => {
  const info = weekInfo || {};
  const driverId = info.driverId && members.some((m) => m.id === info.driverId) ? info.driverId : '';
  const targetMember = driverId ? members.find((m) => m.id === driverId) : null;
  const stamp = Date.now();

  let stops;
  if (Array.isArray(info.stops) && info.stops.length > 0) {
    stops = info.stops.map((s, i) => ({
      id: s.id || `stop_${i}_${stamp}`,
      time: normalizeStopTime(s.time),
      place: s.place || ''
    }));
  } else if (info.departureTime || info.meetingPlace) {
    stops = [{ id: `legacy_${stamp}`, time: normalizeStopTime(info.departureTime), place: info.meetingPlace || '' }];
  } else if (Array.isArray(targetMember?.defaultStops) && targetMember.defaultStops.length > 0) {
    stops = targetMember.defaultStops.map((s, i) => ({
      id: `preset_${i}_${stamp}`,
      time: normalizeStopTime(s.time),
      place: s.place || ''
    }));
  } else {
    stops = [{ id: `init_${stamp}`, time: '오전 07:40', place: '' }];
  }

  const memo = info.weeklyMemo !== undefined ? info.weeklyMemo : targetMember?.defaultMemo || '';
  return { driverId, stops, memo };
};

const weekFormSignature = (driverId, stops, memo) =>
  JSON.stringify([driverId, stops.map((s) => [s.time, s.place]), memo]);

function WeekModal({ weekKey, rangeLabel, members, weekInfo, onClose, onSave, showToast, requestConfirm }) {
  const initialRef = useRef(null);
  if (!initialRef.current) {
    const init = buildWeekFormInitial(weekInfo, members);
    initialRef.current = { ...init, sig: weekFormSignature(init.driverId, init.stops, init.memo) };
  }
  const [driverId, setDriverId] = useState(initialRef.current.driverId);
  const [stops, setStops] = useState(initialRef.current.stops);
  const [memo, setMemo] = useState(initialRef.current.memo);
  const [pickerStopId, setPickerStopId] = useState(null);
  const [saving, setSaving] = useState(false);

  const isDirty = weekFormSignature(driverId, stops, memo) !== initialRef.current.sig;

  const requestClose = () => {
    if (!isDirty) return onClose();
    requestConfirm({
      message: '저장하지 않은 변경사항이 있습니다.\n그대로 닫을까요?',
      confirmLabel: '닫기',
      onConfirm: onClose
    });
  };

  const handleSelectDriver = (id) => {
    setDriverId(id);
    setPickerStopId(null);
    const member = members.find((m) => m.id === id);
    if (member && Array.isArray(member.defaultStops) && member.defaultStops.length > 0) {
      setStops(
        member.defaultStops.map((s, i) => ({
          id: `preset_${id}_${i}_${Date.now()}`,
          time: normalizeStopTime(s.time),
          place: s.place || ''
        }))
      );
      setMemo(member.defaultMemo || '');
      showToast(`[${member.name}] 님의 이전 출발 시간·집결장소 설정을 불러왔습니다.`);
    } else {
      setStops([{ id: `new_${id}_${Date.now()}`, time: '오전 07:40', place: '' }]);
      setMemo('');
      if (member) showToast(`[${member.name}] 님의 저장된 프리셋이 없어 기본 입력란을 열었습니다.`);
    }
  };

  const addStop = () =>
    setStops((prev) => [
      ...prev,
      { id: `stop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, time: '오전 07:40', place: '' }
    ]);

  const changeStop = (id, field, value) =>
    setStops((prev) => prev.map((s) => (s.id === id ? { ...s, [field]: value } : s)));

  const removeStop = (id) => {
    if (stops.length <= 1) return showToast('최소 1개의 출발 시간·집결장소가 필요합니다.');
    setStops((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSave = async () => {
    setSaving(true);
    const ok = await onSave(weekKey, { driverId, stops, memo });
    setSaving(false);
    if (ok) onClose();
  };

  const pickerIndex = stops.findIndex((s) => s.id === pickerStopId);
  const pickerStop = pickerIndex >= 0 ? stops[pickerIndex] : null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={requestClose}
      >
        <div
          className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <span className="text-xs font-bold text-indigo-600">{rangeLabel}</span>
              <h3 className="text-xl font-extrabold text-slate-900">주간 당번 & 운행 설정</h3>
            </div>
            <button
              onClick={requestClose}
              className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">1. 이 주의 카풀 당번 선택</label>
              <span className="text-[11px] font-medium text-blue-600">선택 시 저장된 시간·장소 자동 불러오기</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setDriverId('');
                  setPickerStopId(null);
                }}
                className={`p-2.5 rounded-2xl border font-bold text-sm flex flex-col items-center justify-center gap-0.5 transition-all ${
                  driverId === ''
                    ? 'bg-slate-800 text-white border-slate-800 shadow-md'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Car className={`w-4 h-4 ${driverId === '' ? 'text-amber-300' : 'text-slate-400'}`} />
                  <span>미지정</span>
                </div>
                <span className={`text-[10px] font-medium ${driverId === '' ? 'text-slate-300' : 'text-slate-400'}`}>
                  당번 미배정
                </span>
              </button>
              {members.map((member) => {
                const isSelected = driverId === member.id;
                const hasPreset = Array.isArray(member.defaultStops) && member.defaultStops.length > 0;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => handleSelectDriver(member.id)}
                    className={`p-2.5 rounded-2xl border font-bold text-sm flex flex-col items-center gap-0.5 transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Car className={`w-4 h-4 ${isSelected ? 'text-amber-300' : 'text-slate-400'}`} />
                      <span>{member.name}</span>
                    </div>
                    <span
                      className={`text-[10px] font-medium ${
                        isSelected ? 'text-blue-100' : hasPreset ? 'text-emerald-600' : 'text-slate-400'
                      }`}
                    >
                      {hasPreset ? `저장됨 (${member.defaultStops.length}곳)` : '기본설정'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-bold text-slate-700">
                2. 출발 시간 및 집결 장소 ({stops.length}곳)
              </label>
              <button
                type="button"
                onClick={addStop}
                className="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>장소 추가</span>
              </button>
            </div>

            {stops.map((stop, idx) => (
              <div key={stop.id} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-indigo-700 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{idx + 1}차 출발 / 집결지</span>
                  </span>
                  {stops.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeStop(stop.id)}
                      className="text-[11px] font-bold text-red-500 hover:text-red-700 flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-red-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>삭제</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[128px_1fr] gap-2 items-center">
                  <div>
                    <span className="block text-[10px] font-bold text-slate-500 mb-1">출발 시간</span>
                    <button
                      type="button"
                      onClick={() => setPickerStopId(stop.id)}
                      className="w-full px-2.5 py-2 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-xs font-extrabold text-blue-700 flex items-center justify-between gap-1"
                    >
                      <span className="flex items-center gap-1 truncate">
                        <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="truncate">{stop.time}</span>
                      </span>
                      <span className="text-[10px] text-blue-500 shrink-0">선택</span>
                    </button>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">집결 장소</label>
                    <input
                      type="text"
                      value={stop.place}
                      onChange={(e) => changeStop(stop.id, 'place', e.target.value)}
                      placeholder="예: ○○아파트 정문 / △△역 2번출구"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-sm font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <label className="block text-xs font-bold text-slate-700 mb-1">3. 주간 특이사항 메모 (선택)</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="예: 출발 5분 전 미리 나와주세요"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-400 text-white font-bold text-base shadow-md transition-colors"
          >
            {saving ? '저장 중...' : '저장 및 당번 프리셋 업데이트'}
          </button>
        </div>
      </div>

      {pickerStop && (
        <div
          className="fixed inset-0 z-[55] bg-slate-900/65 flex items-center justify-center p-4"
          onClick={() => setPickerStopId(null)}
        >
          <div
            className="bg-white w-full max-w-xs rounded-3xl p-4 shadow-2xl border border-slate-200 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold text-slate-900">{pickerIndex + 1}차 출발 시간 선택</h4>
              <button
                type="button"
                onClick={() => setPickerStopId(null)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
                aria-label="시간 선택 닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <TimeWheelPicker
              valueTime={pickerStop.time}
              stopIndex={pickerIndex}
              onChangeTime={(t) => changeStop(pickerStop.id, 'time', t)}
            />
            <button
              type="button"
              onClick={() => setPickerStopId(null)}
              className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm"
            >
              시간 적용 ({pickerStop.time})
            </button>
          </div>
        </div>
      )}
    </>
  );
}

// ==========================================
// 5. 일별 모달
// ==========================================
function DayModal({
  day, members, weekDriverId, dayInfo,
  onClose, onSetStatus, onSetSubstitute, onSetAll, onSaveNote, requestConfirm
}) {
  const [noteInput, setNoteInput] = useState(dayInfo?.note || '');
  const savedNote = dayInfo?.note || '';
  const isDirty = noteInput.trim() !== savedNote;

  const { regularDriver, substituteDriver, isAllVacation, isDriverMissingAlert, statuses } = analyzeDay(
    members,
    weekDriverId,
    dayInfo
  );

  const requestClose = () => {
    if (!isDirty) return onClose();
    requestConfirm({
      message: '저장하지 않은 메모가 있습니다.\n그대로 닫을까요?',
      confirmLabel: '닫기',
      onConfirm: onClose
    });
  };

  const handleDone = async () => {
    if (isDirty) await onSaveNote(day.dateKey, noteInput.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={requestClose}
    >
      <div
        className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <span className="text-xs font-bold text-blue-600">일별 탑승 & 대리기사 관리</span>
            <h3 className="text-xl font-extrabold text-slate-900">
              {day.displayDate} ({day.dayName}요일)
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSetAll(day.dateKey, 'vacation')}
              className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-xs font-bold flex items-center gap-1"
            >
              <Palmtree className="w-3.5 h-3.5" />
              <span>전체 휴가</span>
            </button>
            <button
              type="button"
              onClick={() => onSetAll(day.dateKey, 'ride')}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>초기화</span>
            </button>
            <button
              type="button"
              onClick={requestClose}
              className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
              aria-label="닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div
          className={`p-3.5 rounded-2xl border space-y-2.5 ${
            isDriverMissingAlert
              ? 'bg-red-50 border-red-400 ring-2 ring-red-500/20'
              : isAllVacation
              ? 'bg-amber-50 border-amber-300'
              : substituteDriver
              ? 'bg-emerald-50 border-emerald-300'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {isDriverMissingAlert ? (
              <ShieldAlert className="w-5 h-5 text-red-600 shrink-0" />
            ) : isAllVacation ? (
              <Palmtree className="w-5 h-5 text-amber-600 shrink-0" />
            ) : (
              <Car className="w-5 h-5 text-blue-600 shrink-0" />
            )}
            <div>
              <p className="text-xs font-extrabold text-slate-900">
                {isDriverMissingAlert
                  ? `⚠️ 주간 당번(${regularDriver?.name})이 미탑승/휴가입니다!`
                  : isAllVacation
                  ? '🌴 전원 휴가일로 카풀 운행이 없습니다.'
                  : substituteDriver
                  ? `✅ 대리기사 [${substituteDriver.name}] 지정 완료`
                  : `오늘의 기본 당번: ${regularDriver?.name || '미지정'}`}
              </p>
              <p className="text-[11px] text-slate-600 mt-0.5">
                {isDriverMissingAlert
                  ? '아래에서 대리기사를 지정하면 달력 빨간색 경고가 해제됩니다.'
                  : isAllVacation
                  ? '전체 휴가 상태이므로 대리기사를 지정하지 않아도 됩니다.'
                  : '당번 대신 운전할 대리기사를 지정할 수 있습니다.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => onSetSubstitute(day.dateKey, '')}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border ${
                !substituteDriver
                  ? 'bg-slate-800 text-white border-slate-800'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
              }`}
            >
              대리 없음 (기본 당번)
            </button>
            {members
              .filter((m) => m.id !== regularDriver?.id)
              .map((member) => {
                const selected = substituteDriver?.id === member.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => onSetSubstitute(day.dateKey, member.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1 ${
                      selected
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                        : isDriverMissingAlert
                        ? 'bg-white text-red-700 border-red-300 hover:bg-red-100'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-blue-50'
                    }`}
                  >
                    <Car className="w-3.5 h-3.5" />
                    <span>{member.name} 대리</span>
                  </button>
                );
              })}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-xs font-bold text-slate-600">멤버별 탑승 여부 선택</p>
          {members.map((member) => {
            const current = statuses[member.id] || 'ride';
            return (
              <div
                key={member.id}
                className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-sm sm:text-base text-slate-900">{member.name}</span>
                  {regularDriver?.id === member.id && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-extrabold">주간당번</span>
                  )}
                  {substituteDriver?.id === member.id && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold">대리기사</span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    ['ride', UserCheck, '탑승'],
                    ['absent', UserX, '미탑승'],
                    ['vacation', Palmtree, '휴가']
                  ].map(([key, Icon, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onSetStatus(day.dateKey, member.id, key)}
                      className={`py-2 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all ${
                        current === key ? STATUS_CONFIG[key].activeBtnClass : STATUS_CONFIG[key].inactiveBtnClass
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">이 날짜의 한줄 메모 (선택)</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="예: 퇴근 시 각자 이동"
              className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={() => onSaveNote(day.dateKey, noteInput.trim())}
              disabled={!isDirty}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:bg-slate-300 text-white text-xs font-bold shrink-0"
            >
              저장
            </button>
          </div>
          {isDirty && <p className="text-[11px] text-amber-600 font-bold">저장하지 않은 메모가 있습니다. (확인 완료를 누르면 함께 저장됩니다)</p>}
        </div>

        <button
          onClick={handleDone}
          className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-md transition-colors"
        >
          확인 완료
        </button>
      </div>
    </div>
  );
}

// ==========================================
// 6. 멤버 / 관리자 / 안내 모달
// ==========================================
function MemberModal({ members, onAdd, onUpdate, onDelete, onClose }) {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900">카풀 멤버 관리</h3>
            <p className="text-xs text-slate-500">인원이 늘어나도 제한 없이 추가할 수 있습니다.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600" aria-label="닫기">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            if (await onAdd(newName.trim())) setNewName('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="새 멤버 이름 입력 (예: 정사원)"
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-medium focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center gap-1 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>추가</span>
          </button>
        </form>

        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {members.map((member, idx) => (
            <div key={member.id} className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
              {editingId === member.id ? (
                <div className="flex-1 flex items-center gap-2">
                  <input
                    type="text"
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-blue-400 text-sm font-bold"
                    autoFocus
                  />
                  <button
                    onClick={async () => {
                      if (await onUpdate(member.id, editingName)) setEditingId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                  >
                    저장
                  </button>
                  <button onClick={() => setEditingId(null)} className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">
                    취소
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs font-bold flex items-center justify-center">
                      {idx + 1}
                    </span>
                    <span className="font-bold text-slate-800">{member.name}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => {
                        setEditingId(member.id);
                        setEditingName(member.name);
                      }}
                      className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg"
                      aria-label="이름 수정"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => onDelete(member)}
                      className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      aria-label="멤버 삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <button onClick={onClose} className="w-full py-3 rounded-2xl bg-slate-800 text-white font-bold text-sm">
          닫기
        </button>
      </div>
    </div>
  );
}

function AdminModal({ currentUserPin, initialPin, onSave, onClose }) {
  const [pinValue, setPinValue] = useState(initialPin);
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4 border border-amber-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">관리자 모드 설정</h3>
              <p className="text-[11px] text-slate-500">멤버 공용 입장 비밀번호 관리</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200/80 space-y-1">
          <p className="text-[11px] font-bold text-amber-900">현재 설정된 일반 입장 비밀번호</p>
          <p className="text-lg font-extrabold text-slate-900 tracking-wider">{currentUserPin}</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(pinValue);
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">새 일반 비밀번호 입력 (숫자/문자 모두 가능)</label>
            <div className="relative">
              <Settings className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pinValue}
                onChange={(e) => setPinValue(e.target.value)}
                placeholder="새 일반 비밀번호 입력"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-extrabold text-slate-900 focus:outline-none focus:border-blue-600"
              />
            </div>
            <p className="text-[11px] text-slate-400 mt-1">변경 즉시 모든 멤버의 로그인 화면에 반영됩니다.</p>
          </div>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm">
              취소
            </button>
            <button type="submit" className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm">
              비밀번호 저장
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function GuideModal({ onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Smartphone className="w-5 h-5 text-blue-600" />
            <h3 className="font-extrabold text-slate-900 text-base">어플처럼 바로 실행하기</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-full bg-slate-100 text-slate-600" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-3 text-sm text-slate-600">
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-slate-900 mb-1">📱 아이폰 (Safari)</p>
            <p className="text-xs leading-relaxed">
              화면 하단 중앙의 <strong>공유 버튼(네모 위 화살표)</strong>을 누른 뒤 <strong>[홈 화면에 추가]</strong>를 선택하세요.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="font-bold text-slate-900 mb-1">🤖 안드로이드 (Chrome / 삼성인터넷)</p>
            <p className="text-xs leading-relaxed">
              우측 상단 <strong>메뉴(⋮)</strong>를 누른 뒤 <strong>[홈 화면에 추가]</strong> 또는 <strong>[앱 설치]</strong>를 선택하세요.
            </p>
          </div>
        </div>
        <button onClick={onClose} className="w-full py-3 rounded-2xl bg-blue-600 text-white font-bold text-sm">
          확인했어요
        </button>
      </div>
    </div>
  );
}

// ==========================================
// 7. 전달사항 섹션
// ==========================================
function NoticeSection({ notices, members, onAdd, onUpdate, onDelete }) {
  const [author, setAuthor] = useState('');
  const [content, setContent] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingContent, setEditingContent] = useState('');

  return (
    <section className="bg-white rounded-2xl p-4 shadow-xs border border-slate-200/80 space-y-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-5 h-5 text-blue-600" />
          <h3 className="font-bold text-slate-900 text-base">전달사항 & 공지</h3>
        </div>
        <span className="text-xs text-slate-400">총 {notices.length}건</span>
      </div>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!content.trim()) return;
          if (await onAdd(author, content)) setContent('');
        }}
        className="bg-slate-50 p-3 rounded-xl border border-slate-200/80"
      >
        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-500"
          >
            <option value="">작성자 선택</option>
            {members.map((m) => (
              <option key={m.id} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="전달할 내용을 입력하세요 (예: 이번 주 금요일은 회식으로 각자 이동)"
            className="flex-1 px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={!content.trim()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-1.5 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>등록</span>
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {notices.length === 0 ? (
          <p className="text-center text-sm text-slate-400 py-5">등록된 전달사항이 없습니다.</p>
        ) : (
          notices.map((notice) => (
            <div key={notice.id} className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-xs font-bold">{notice.author}</span>
                  <span className="text-[11px] text-slate-400">{formatTimeAgo(notice.createdAt)}</span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setEditingId(notice.id);
                      setEditingContent(notice.content);
                    }}
                    className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"
                    aria-label="수정"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => onDelete(notice)}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                    aria-label="삭제"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {editingId === notice.id ? (
                <div className="flex gap-1.5 pt-1">
                  <input
                    type="text"
                    value={editingContent}
                    onChange={(e) => setEditingContent(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-blue-400 text-sm"
                  />
                  <button
                    onClick={async () => {
                      if (await onUpdate(notice.id, editingContent)) setEditingId(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                  >
                    저장
                  </button>
                  <button onClick={() => setEditingId(null)} className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold">
                    취소
                  </button>
                </div>
              ) : (
                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">{notice.content}</p>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}

// ==========================================
// 8. 달력 날짜 셀 (memo로 불필요한 재렌더 방지)
// ==========================================
const CalendarCell = memo(function CalendarCell({ day, dayInfo, weekDriverId, members, onSelect }) {
  const { activeDriver, substituteDriver, isAllVacation, isDriverMissingAlert, sortedMembers, statuses, note } =
    useMemo(() => analyzeDay(members, weekDriverId, dayInfo), [members, weekDriverId, dayInfo]);

  const cellBgClass = isDriverMissingAlert
    ? 'bg-red-100/95 hover:bg-red-200/80 ring-2 ring-inset ring-red-500'
    : isAllVacation
    ? 'bg-amber-50/75 hover:bg-amber-100/70'
    : day.isToday
    ? 'bg-blue-50/70 hover:bg-blue-100/60 ring-2 ring-inset ring-blue-500'
    : day.isCurrentMonth
    ? 'bg-white hover:bg-slate-50'
    : 'bg-slate-50/60 hover:bg-slate-100/70 opacity-75';

  const open = () => onSelect(day);

  return (
    <div
      onClick={open}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      }}
      className={`p-1 sm:p-1.5 border-r last:border-r-0 border-slate-200 min-h-[112px] sm:min-h-[136px] flex flex-col justify-between cursor-pointer transition-all min-w-0 ${cellBgClass}`}
    >
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-0.5 mb-1">
          <span
            className={`text-xs font-extrabold px-1 py-0.5 rounded leading-none ${
              day.isToday
                ? 'bg-blue-600 text-white'
                : isDriverMissingAlert
                ? 'text-red-900 bg-red-200/80'
                : isAllVacation
                ? 'text-amber-900 bg-amber-200/80'
                : day.dayName === '토'
                ? 'text-blue-600'
                : day.dayName === '일'
                ? 'text-red-600'
                : 'text-slate-700'
            }`}
          >
            {day.dayOfMonth}
          </span>
          {isDriverMissingAlert ? (
            <span className="px-1 py-0.5 rounded bg-red-600 text-white text-[10px] font-extrabold leading-none">부재!</span>
          ) : substituteDriver ? (
            <span className="px-1 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold leading-none">대리</span>
          ) : null}
        </div>

        <div className="space-y-0.5 sm:space-y-1">
          {sortedMembers.map((member) => {
            const isCurrentDriver = activeDriver?.id === member.id;
            const stConfig = STATUS_CONFIG[statuses[member.id] || 'ride'] || STATUS_CONFIG.ride;

            if (isCurrentDriver) {
              return (
                <div
                  key={member.id}
                  className={`px-1 py-0.5 sm:px-1.5 sm:py-1 rounded-md border flex items-center justify-between gap-0.5 min-w-0 ${
                    isDriverMissingAlert
                      ? 'bg-red-600 text-white border-red-700'
                      : isAllVacation
                      ? 'bg-amber-500 text-white border-amber-600'
                      : substituteDriver
                      ? 'bg-emerald-600 text-white border-emerald-700'
                      : 'bg-blue-600 text-white border-blue-700'
                  }`}
                >
                  <div className="flex items-center gap-0.5 min-w-0">
                    <Car className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 stroke-[2.5] text-amber-200" />
                    <span className="font-extrabold text-[11px] sm:text-xs truncate leading-tight">{member.name}</span>
                  </div>
                  <span className="hidden sm:inline text-[10px] font-bold px-1 rounded bg-black/20 shrink-0">
                    {isDriverMissingAlert || isAllVacation ? stConfig.shortLabel : substituteDriver ? '대리' : '당번'}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={member.id}
                className={`px-1 py-0.5 rounded border text-[11px] font-bold flex items-center justify-between gap-0.5 min-w-0 leading-tight ${stConfig.pillClass}`}
              >
                <span className="truncate">{member.name}</span>
                <span className="hidden sm:inline text-[10px] opacity-85 shrink-0">{stConfig.shortLabel}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-1 pt-0.5 border-t border-black/5">
        {isDriverMissingAlert ? (
          <p className="text-[10px] font-extrabold text-red-800 text-center leading-tight">대리 지정</p>
        ) : note ? (
          <p className="text-[10px] text-slate-600 truncate flex items-center gap-0.5 leading-tight">
            <MessageSquare className="w-2.5 h-2.5 text-blue-500 shrink-0" />
            <span className="truncate">{note}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
});

// ==========================================
// 9. 메인 앱
// ==========================================
export default function App() {
  const [authRole, setAuthRole] = useState(() => {
    try {
      const saved = sessionStorage.getItem('carpool_auth_role');
      return saved === 'admin' || saved === 'user' ? saved : null;
    } catch {
      return null;
    }
  });
  const isUnlocked = authRole === 'user' || authRole === 'admin';
  const isAdmin = authRole === 'admin';

  const [currentUserPin, setCurrentUserPin] = useState(DEFAULT_USER_PIN);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');

  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const [members, setMembers] = useState([]);
  const [weeksData, setWeeksData] = useState({});
  const [daysData, setDaysData] = useState({});
  const [notices, setNotices] = useState([]);

  const [todayKey, setTodayKey] = useState(() => formatDateKey(new Date()));
  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const readPref = (key, fallback) => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    } catch {
      return fallback;
    }
  };
  const [includeWeekend, setIncludeWeekend] = useState(() => readPref('carpool_pref_weekend', false));
  const [pinThisWeekTop, setPinThisWeekTop] = useState(() => readPref('carpool_pref_pinTop', true));
  const [fullViewportWidth, setFullViewportWidth] = useState(() => readPref('carpool_pref_fullWidth', true));

  const [selectedWeekModal, setSelectedWeekModal] = useState(null);
  const [selectedDayModal, setSelectedDayModal] = useState(null);
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [confirmState, setConfirmState] = useState(null);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2600);
  }, []);

  useEffect(() => () => toastTimerRef.current && clearTimeout(toastTimerRef.current), []);

  const requestConfirm = useCallback((cfg) => setConfirmState(cfg), []);

  const savePref = (key, setter) => (updater) =>
    setter((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        localStorage.setItem(key, next ? '1' : '0');
      } catch {
        // 무시
      }
      return next;
    });
  const setIncludeWeekendPersist = savePref('carpool_pref_weekend', setIncludeWeekend);
  const setPinTopPersist = savePref('carpool_pref_pinTop', setPinThisWeekTop);
  const setFullWidthPersist = savePref('carpool_pref_fullWidth', setFullViewportWidth);

  // ---------- 오늘 날짜 갱신 (자정 / 앱 복귀 시) ----------
  useEffect(() => {
    const update = () =>
      setTodayKey((prev) => {
        const next = formatDateKey(new Date());
        return next === prev ? prev : next;
      });
    const timer = setInterval(update, 60000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('focus', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('focus', update);
    };
  }, []);

  // ---------- PIN ----------
  const handlePinSubmit = (e) => {
    e.preventDefault();
    const entered = pinInput.trim();
    if (!entered) return;
    const persist = (role) => {
      try {
        sessionStorage.setItem('carpool_auth_role', role);
      } catch {
        // 무시
      }
    };
    if (entered === ADMIN_PIN) {
      setAuthRole('admin');
      persist('admin');
      showToast('관리자 모드로 입장했습니다. 상단 [관리자] 버튼에서 일반 비밀번호를 변경할 수 있습니다.');
    } else if (entered === currentUserPin) {
      setAuthRole('user');
      persist('user');
    } else {
      setPinError('비밀번호가 일치하지 않습니다. 다시 입력해 주세요.');
    }
    if (entered === ADMIN_PIN || entered === currentUserPin) setPinError('');
    setPinInput('');
  };

  const handleLockApp = () => {
    setAuthRole(null);
    setIsAdminModalOpen(false);
    setPinInput('');
    setPinError('');
    try {
      sessionStorage.removeItem('carpool_auth_role');
    } catch {
      // 무시
    }
  };

  const handleSaveNewUserPin = async (value) => {
    if (!user || !isAdmin) return;
    const trimmed = value.trim();
    if (!trimmed) return showToast('새 일반 비밀번호를 입력해 주세요.');
    if (trimmed === ADMIN_PIN) return showToast('관리자 비밀번호와 다른 비밀번호로 설정해 주세요.');
    try {
      await setDoc(docRef('carpool_settings', 'security'), { userPin: trimmed, updatedAt: Date.now() }, { merge: true });
      setCurrentUserPin(trimmed);
      setIsAdminModalOpen(false);
      showToast(`일반 입장 비밀번호가 [${trimmed}] (으)로 변경되었습니다.`);
    } catch (err) {
      console.error('비밀번호 변경 실패:', err);
      showToast('비밀번호 저장 중 오류가 발생했습니다.');
    }
  };

  // ---------- Firebase 인증 ----------
  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
          await signInWithCustomToken(auth, __initial_auth_token);
        } else {
          await signInAnonymously(auth);
        }
      } catch (err) {
        console.error('인증 오류:', err);
      }
    };
    initAuth();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) setLoading(false);
    });
    return () => unsub();
  }, []);

  // ---------- 달력 범위 ----------
  const calendarWeeks = useMemo(() => {
    const base = getMonthCalendarWeeks(viewDate.year, viewDate.month, todayKey);
    if (!pinThisWeekTop) return base;

    const now = new Date();
    const isCurrentRealMonth = viewDate.year === now.getFullYear() && viewDate.month === now.getMonth();
    if (!isCurrentRealMonth) return base;

    const startMonday = getMondayOfWeek(now);
    const total = Math.max(base.length, 5);
    return Array.from({ length: total }, (_, w) => {
      const monday = new Date(startMonday);
      monday.setDate(startMonday.getDate() + w * 7);
      return buildWeek(monday, viewDate.month, todayKey);
    });
  }, [viewDate.year, viewDate.month, pinThisWeekTop, todayKey]);

  const rangeStart = calendarWeeks[0].days[0].dateKey;
  const rangeEnd = calendarWeeks[calendarWeeks.length - 1].days[6].dateKey;
  const thisWeekMondayKey = useMemo(() => formatDateKey(getMondayOfWeek(new Date())), [todayKey]);

  // ---------- 초기 데이터 (1회) ----------
  useEffect(() => {
    if (!user) return;
    ensureInitialData().catch((err) => console.error('초기 데이터 생성 오류:', err));
  }, [user]);

  // ---------- 실시간 구독 (고정 컬렉션) ----------
  useEffect(() => {
    if (!user) return;

    const unsubSecurity = onSnapshot(
      docRef('carpool_settings', 'security'),
      (snap) => {
        if (snap.exists() && snap.data()?.userPin) setCurrentUserPin(String(snap.data().userPin));
      },
      (err) => console.error('보안 설정 구독 오류:', err)
    );

    const unsubMembers = onSnapshot(
      colRef('carpool_members'),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (a.order ?? a.createdAt ?? 0) - (b.order ?? b.createdAt ?? 0));
        setMembers(list);
      },
      (err) => console.error('멤버 데이터 구독 오류:', err)
    );

    const unsubWeeks = onSnapshot(
      colRef('carpool_weeks'),
      (snapshot) => {
        const map = {};
        snapshot.docs.forEach((d) => {
          map[d.id] = d.data();
        });
        setWeeksData(map);
      },
      (err) => console.error('주간 데이터 구독 오류:', err)
    );

    const unsubNotices = onSnapshot(
      colRef('carpool_notices'),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        setNotices(list);
      },
      (err) => console.error('전달사항 구독 오류:', err)
    );

    return () => {
      unsubSecurity();
      unsubMembers();
      unsubWeeks();
      unsubNotices();
    };
  }, [user]);

  // ---------- 일별 데이터: 표시 중인 날짜 범위만 구독 ----------
  useEffect(() => {
    if (!user) return;
    const q = query(
      colRef('carpool_days'),
      where(documentId(), '>=', rangeStart),
      where(documentId(), '<=', rangeEnd)
    );
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        setDaysData((prev) => {
          const next = { ...prev };
          snapshot.docChanges().forEach((ch) => {
            if (ch.type === 'removed') delete next[ch.doc.id];
            else next[ch.doc.id] = ch.doc.data();
          });
          return next;
        });
      },
      (err) => console.error('일별 데이터 구독 오류:', err)
    );
    return () => unsub();
  }, [user, rangeStart, rangeEnd]);

  // ==========================================
  // 데이터 조작 핸들러
  // ==========================================
  const handleMoveMonth = (offset) =>
    setViewDate((prev) => {
      const next = new Date(prev.year, prev.month + offset, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });

  const handleGoTodayMonth = () => {
    const now = new Date();
    setViewDate({ year: now.getFullYear(), month: now.getMonth() });
  };

  const handleSaveWeek = async (weekKey, { driverId, stops, memo }) => {
    if (!user) return false;
    try {
      const driverIdToSave = driverId || '';
      const cleaned = stops
        .map((s, idx) => ({
          id: s.id || `stop_${idx + 1}`,
          time: normalizeStopTime(s.time),
          place: (s.place || '').trim()
        }))
        .filter((s) => s.place !== '');

      const finalStops =
        cleaned.length > 0
          ? cleaned
          : [{ id: 'stop_1', time: normalizeStopTime(stops[0]?.time), place: '정문 앞 버스정류장' }];
      const first = finalStops[0];
      const trimmedMemo = memo.trim();

      const batch = writeBatch(db);
      batch.set(
        docRef('carpool_weeks', weekKey),
        {
          driverId: driverIdToSave,
          stops: finalStops,
          departureTime: first.time,
          meetingPlace: first.place,
          weeklyMemo: trimmedMemo,
          updatedAt: Date.now()
        },
        { merge: true }
      );
      if (driverIdToSave && members.some((m) => m.id === driverIdToSave)) {
        batch.set(
          docRef('carpool_members', driverIdToSave),
          { defaultStops: finalStops, defaultMemo: trimmedMemo, presetUpdatedAt: Date.now() },
          { merge: true }
        );
      }
      await batch.commit();

      const driverObj = members.find((m) => m.id === driverIdToSave);
      showToast(
        driverObj
          ? `[${driverObj.name}] 운행 설정 및 개인 프리셋이 저장되었습니다.`
          : '주간 당번이 [미지정] 상태로 저장되었습니다.'
      );
      return true;
    } catch (err) {
      console.error('주간 정보 저장 실패:', err);
      showToast('저장 중 오류가 발생했습니다.');
      return false;
    }
  };

  const handleSetMemberDayStatus = async (dateKey, memberId, status) => {
    if (!user) return;
    try {
      const existing = daysData[dateKey] || {};
      const payload = { statuses: { [memberId]: status }, updatedAt: Date.now() };
      if (existing.substituteDriverId === memberId && status !== 'ride') {
        payload.substituteDriverId = '';
        showToast('대리기사가 미탑승/휴가로 변경되어 대리 지정이 해제되었습니다.');
      }
      await setDoc(docRef('carpool_days', dateKey), payload, { merge: true });
    } catch (err) {
      console.error('상태 변경 실패:', err);
      showToast('상태 변경에 실패했습니다.');
    }
  };

  const handleSetSubstituteDriver = async (dateKey, subDriverId) => {
    if (!user) return;
    try {
      const payload = { substituteDriverId: subDriverId || '', updatedAt: Date.now() };
      if (subDriverId) payload.statuses = { [subDriverId]: 'ride' };
      await setDoc(docRef('carpool_days', dateKey), payload, { merge: true });
      if (subDriverId) {
        const sub = members.find((m) => m.id === subDriverId);
        showToast(`[${sub?.name}] 님이 대리기사로 지정되어 정상 운행 상태로 복귀했습니다!`);
      } else {
        showToast('대리기사 지정이 해제되었습니다.');
      }
    } catch (err) {
      console.error('대리기사 지정 실패:', err);
      showToast('대리기사 지정 중 오류가 발생했습니다.');
    }
  };

  const handleSetAllForDay = async (dateKey, status) => {
    if (!user) return;
    try {
      const statuses = {};
      members.forEach((m) => {
        statuses[m.id] = status;
      });
      await setDoc(
        docRef('carpool_days', dateKey),
        { statuses, substituteDriverId: '', updatedAt: Date.now() },
        { merge: true }
      );
      showToast(status === 'vacation' ? '전원 [휴가] 상태로 변경되었습니다.' : '전원 [탑승] 및 기본 당번 상태로 초기화되었습니다.');
    } catch (err) {
      console.error('전체 상태 설정 실패:', err);
      showToast('전체 상태 설정 중 오류가 발생했습니다.');
    }
  };

  const handleSaveDayNote = async (dateKey, note) => {
    if (!user) return;
    try {
      await setDoc(docRef('carpool_days', dateKey), { note, updatedAt: Date.now() }, { merge: true });
      showToast('날짜 메모가 저장되었습니다.');
    } catch (err) {
      console.error('일별 메모 저장 실패:', err);
      showToast('메모 저장에 실패했습니다.');
    }
  };

  const handleAddMember = async (name) => {
    if (!user || !name) return false;
    try {
      const newId = `member_${Date.now()}`;
      const maxOrder = members.reduce((max, m) => Math.max(max, m.order || 0), 0);
      await setDoc(docRef('carpool_members', newId), { id: newId, name, order: maxOrder + 1, createdAt: Date.now() });
      showToast(`[${name}] 멤버가 추가되었습니다.`);
      return true;
    } catch (err) {
      console.error('멤버 추가 실패:', err);
      showToast('멤버 추가에 실패했습니다.');
      return false;
    }
  };

  const handleUpdateMember = async (memberId, name) => {
    const trimmed = name.trim();
    if (!user || !trimmed) return false;
    try {
      await updateDoc(docRef('carpool_members', memberId), { name: trimmed });
      showToast('멤버 이름이 수정되었습니다.');
      return true;
    } catch (err) {
      console.error('멤버 수정 실패:', err);
      showToast('멤버 이름 수정에 실패했습니다.');
      return false;
    }
  };

  const requestDeleteMember = (member) => {
    if (members.length <= 1) return showToast('최소 1명의 멤버는 유지되어야 합니다.');
    const driverWeeks = Object.values(weeksData).filter((w) => w.driverId === member.id).length;
    const subDays = Object.values(daysData).filter((d) => d.substituteDriverId === member.id).length;
    const warnings = [];
    if (driverWeeks > 0) warnings.push(`당번으로 지정된 주가 ${driverWeeks}주 있습니다. 삭제하면 해당 주는 [미지정]으로 표시됩니다.`);
    if (subDays > 0) warnings.push(`대리기사로 지정된 날이 ${subDays}일 있습니다. (표시 중인 기간 기준)`);

    requestConfirm({
      message: `[${member.name}] 멤버를 삭제할까요?${warnings.length ? `\n\n${warnings.join('\n')}` : ''}`,
      confirmLabel: '삭제',
      onConfirm: async () => {
        try {
          await deleteDoc(docRef('carpool_members', member.id));
          showToast(`[${member.name}] 멤버가 삭제되었습니다.`);
        } catch (err) {
          console.error('멤버 삭제 실패:', err);
          showToast('멤버 삭제에 실패했습니다.');
        }
      }
    });
  };

  const handleAddNotice = async (author, content) => {
    if (!user || !content.trim()) return false;
    try {
      const newId = `notice_${Date.now()}`;
      await setDoc(docRef('carpool_notices', newId), {
        id: newId,
        author: author.trim() || members[0]?.name || '익명 멤버',
        content: content.trim(),
        createdAt: Date.now()
      });
      showToast('전달사항이 등록되었습니다.');
      return true;
    } catch (err) {
      console.error('전달사항 등록 실패:', err);
      showToast('전달사항 등록에 실패했습니다.');
      return false;
    }
  };

  const handleUpdateNotice = async (noticeId, content) => {
    if (!user || !content.trim()) return false;
    try {
      await updateDoc(docRef('carpool_notices', noticeId), { content: content.trim(), updatedAt: Date.now() });
      showToast('전달사항이 수정되었습니다.');
      return true;
    } catch (err) {
      console.error('전달사항 수정 실패:', err);
      showToast('전달사항 수정 중 오류가 발생했습니다.');
      return false;
    }
  };

  const requestDeleteNotice = (notice) => {
    const preview = notice.content.length > 30 ? `${notice.content.slice(0, 30)}…` : notice.content;
    requestConfirm({
      message: `이 전달사항을 삭제할까요?\n\n"${preview}"`,
      confirmLabel: '삭제',
      onConfirm: async () => {
        try {
          await deleteDoc(docRef('carpool_notices', notice.id));
          showToast('전달사항이 삭제되었습니다.');
        } catch (err) {
          console.error('전달사항 삭제 실패:', err);
          showToast('전달사항 삭제 중 오류가 발생했습니다.');
        }
      }
    });
  };

  // ==========================================
  // 파생 값
  // ==========================================
  const visibleDayHeaders = includeWeekend ? DAY_NAMES : DAY_NAMES.slice(0, 5);
  const thisWeekInfo = weeksData[thisWeekMondayKey] || {};
  const thisWeekDriver = thisWeekInfo.driverId ? members.find((m) => m.id === thisWeekInfo.driverId) || null : null;
  const thisWeekStops = useMemo(() => {
    if (Array.isArray(thisWeekInfo.stops) && thisWeekInfo.stops.length > 0) return thisWeekInfo.stops;
    return [
      {
        id: 'default_1',
        time: thisWeekInfo.departureTime || '오전 07:40',
        place: thisWeekInfo.meetingPlace || '정문 앞 버스정류장'
      }
    ];
  }, [thisWeekInfo]);

  const gridCols = includeWeekend
    ? 'grid-cols-[58px_repeat(7,minmax(0,1fr))] sm:grid-cols-[96px_repeat(7,minmax(0,1fr))]'
    : 'grid-cols-[64px_repeat(5,minmax(0,1fr))] sm:grid-cols-[104px_repeat(5,minmax(0,1fr))]';
  const widthClass = fullViewportWidth ? 'w-full max-w-none' : 'max-w-3xl mx-auto';

  // ==========================================
  // 렌더링
  // ==========================================
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl p-6 shadow-md border border-slate-200 flex flex-col items-center gap-3">
          <Car className="w-8 h-8 text-blue-600 animate-bounce" />
          <p className="text-sm font-bold text-slate-700">카풀 데이터를 불러오는 중입니다...</p>
        </div>
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <PinLockScreen
        pinInput={pinInput}
        setPinInput={setPinInput}
        pinError={pinError}
        clearError={() => setPinError('')}
        onSubmit={handlePinSubmit}
      />
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-100 text-slate-800 pb-16 font-sans selection:bg-blue-200 overflow-x-hidden">
      {toastMsg && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] bg-slate-900/95 text-white px-3.5 py-2.5 rounded-2xl shadow-xl text-xs sm:text-sm font-medium flex items-center gap-2 max-w-[92vw]">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <header className="w-full sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className={`${widthClass} px-2 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 transition-all`}>
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Car className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-sm sm:text-base text-slate-900 tracking-tight truncate">우리끼리 카풀 달력</h1>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  실시간
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-500 truncate">좌측 주간당번 · 날짜 터치로 탑승/대리 설정</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isAdmin && (
              <button
                onClick={() => setIsAdminModalOpen(true)}
                className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-extrabold text-xs border border-amber-300 transition-colors"
                title="관리자 모드: 일반 비밀번호 변경"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                <span>관리자</span>
              </button>
            )}
            <button
              onClick={() => setIsGuideOpen(true)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors"
              title="홈 화면에 앱처럼 추가하기"
              aria-label="앱 설치 팁"
            >
              <Smartphone className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsMemberModalOpen(true)}
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs border border-blue-200 transition-colors"
            >
              <Users className="w-3.5 h-3.5" />
              <span>멤버 ({members.length})</span>
            </button>
            <button
              onClick={handleLockApp}
              className="p-2 rounded-xl bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 transition-colors"
              title="화면 잠금 (로그아웃)"
              aria-label="화면 잠금"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className={`${widthClass} px-1.5 sm:px-4 pt-2 sm:pt-3.5 space-y-2.5 sm:space-y-3.5 transition-all`}>
        {/* 컨트롤 바 */}
        <section className="w-full bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 shadow-xs border border-slate-200/80 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1">
              <button onClick={() => handleMoveMonth(-1)} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700" aria-label="이전 달">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 px-1">
                <h2 className="font-extrabold text-base sm:text-lg text-slate-900">
                  {viewDate.year}년 {viewDate.month + 1}월
                </h2>
                <button onClick={handleGoTodayMonth} className="px-2 py-0.5 text-xs font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                  오늘
                </button>
              </div>
              <button onClick={() => handleMoveMonth(1)} className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700" aria-label="다음 달">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              <button
                onClick={() => setPinTopPersist((p) => !p)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  pinThisWeekTop ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                이번주 맨위 {pinThisWeekTop ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => setFullWidthPersist((p) => !p)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  fullViewportWidth ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                전체폭 {fullViewportWidth ? 'ON' : 'OFF'}
              </button>
              <button
                onClick={() => setIncludeWeekendPersist((p) => !p)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                  includeWeekend ? 'bg-slate-800 text-white border-slate-800' : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                주말 {includeWeekend ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs font-semibold pt-1.5 border-t border-slate-100">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1 text-blue-700"><span className="w-2 h-2 rounded-full bg-blue-600"></span>탑승</span>
              <span className="flex items-center gap-1 text-red-700"><span className="w-2 h-2 rounded-full bg-red-600"></span>미탑승</span>
              <span className="flex items-center gap-1 text-amber-800"><span className="w-2 h-2 rounded-full bg-amber-500"></span>휴가</span>
            </div>
            <span className="text-[11px] text-slate-400">
              {pinThisWeekTop ? '이번 주부터 미래 일정이 연속으로 표시됩니다' : '1주~마지막주 순서로 표시됩니다'}
            </span>
          </div>
        </section>

        {/* 이번 주 당번 배너 */}
        <section className="w-full bg-gradient-to-r from-blue-600 to-indigo-700 rounded-xl sm:rounded-2xl px-3 py-2.5 sm:px-4 sm:py-3 text-white shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0 mt-0.5">
              <Car className="w-5 h-5 text-white" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-semibold text-blue-100">이번 주 당번</span>
                <span className="font-extrabold text-sm sm:text-base text-white">{thisWeekDriver?.name || '미지정'}</span>
                {thisWeekStops.length > 1 && (
                  <span className="text-[11px] font-bold bg-white/20 px-1.5 py-0.5 rounded-full text-amber-200">경유 {thisWeekStops.length}곳</span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {thisWeekStops.map((stop, idx) => (
                  <span key={stop.id || idx} className="inline-flex items-center gap-1 text-xs bg-black/20 px-2 py-0.5 rounded-lg text-blue-50 max-w-full truncate">
                    {thisWeekStops.length > 1 && <strong className="text-amber-300">{idx + 1}차</strong>}
                    <span className="truncate">
                      {stop.time || '시간미정'} · {stop.place || '장소미정'}
                    </span>
                  </span>
                ))}
              </div>
              {thisWeekInfo.weeklyMemo && <p className="text-xs text-amber-200 font-medium truncate">📢 {thisWeekInfo.weeklyMemo}</p>}
            </div>
          </div>
          <button
            onClick={() => setSelectedWeekModal({ weekKey: thisWeekMondayKey, rangeLabel: '이번 주 운행 설정' })}
            className="px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white border border-white/25 transition-colors shrink-0"
          >
            설정
          </button>
        </section>

        {/* 달력 */}
        <section className="w-full bg-white rounded-xl sm:rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className={`grid border-b border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-600 ${gridCols}`}>
            <div className="py-2 px-1 text-center bg-indigo-50/80 text-indigo-900 border-r border-slate-200 flex flex-col items-center justify-center leading-tight">
              <span>당번</span>
              <span className="text-[10px] font-medium text-indigo-600">변경</span>
            </div>
            {visibleDayHeaders.map((dayName) => (
              <div
                key={dayName}
                className={`py-2 px-0.5 text-center border-r last:border-r-0 border-slate-200 ${
                  dayName === '토' ? 'text-blue-600' : dayName === '일' ? 'text-red-600' : 'text-slate-700'
                }`}
              >
                {dayName}
              </div>
            ))}
          </div>

          <div className="divide-y divide-slate-200">
            {calendarWeeks.map((week) => {
              const weekInfo = weeksData[week.weekKey] || {};
              const weeklyDriver = weekInfo.driverId ? members.find((m) => m.id === weekInfo.driverId) || null : null;
              const weekStops =
                Array.isArray(weekInfo.stops) && weekInfo.stops.length > 0
                  ? weekInfo.stops
                  : weekInfo.departureTime || weekInfo.meetingPlace
                  ? [{ id: 's0', time: weekInfo.departureTime || '', place: weekInfo.meetingPlace || '' }]
                  : [];
              const isThisWeek = week.weekKey === thisWeekMondayKey;
              const visibleDays = includeWeekend ? week.days : week.days.slice(0, 5);

              return (
                <div key={week.weekKey} className={`grid ${gridCols} ${isThisWeek ? 'bg-blue-50/30' : ''}`}>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekModal({ weekKey: week.weekKey, rangeLabel: week.rangeLabel })}
                    className={`p-1 sm:p-2 border-r border-slate-200 flex flex-col items-center justify-center text-center cursor-pointer group hover:bg-indigo-100/70 active:scale-[0.98] min-w-0 ${
                      isThisWeek ? 'bg-indigo-50/95 border-l-4 border-l-blue-600' : 'bg-slate-50/90'
                    }`}
                  >
                    <span className="text-[10px] font-semibold text-slate-400 mb-0.5 leading-none">{week.rangeLabel}</span>
                    <div
                      className={`w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform my-0.5 ${
                        weeklyDriver ? 'bg-blue-600' : 'bg-slate-400'
                      }`}
                    >
                      <Car className="w-5 h-5 sm:w-7 sm:h-7 stroke-[2.3]" />
                    </div>
                    <span
                      className={`font-extrabold text-xs sm:text-sm leading-tight truncate w-full ${
                        weeklyDriver ? 'text-slate-900' : 'text-slate-400'
                      }`}
                    >
                      {weeklyDriver?.name || '미지정'}
                    </span>
                    {weekStops.length > 0 && (
                      <div className="mt-1 w-full space-y-0.5 hidden sm:block">
                        {weekStops.slice(0, 2).map((st, idx) => (
                          <div
                            key={st.id || idx}
                            className="text-[11px] font-semibold text-indigo-800 bg-indigo-100/80 px-1 py-0.5 rounded leading-tight truncate"
                            title={`${st.time} ${st.place}`}
                          >
                            {(st.time || '').replace('오전 ', '')}
                            {st.place ? ` · ${st.place}` : ''}
                          </div>
                        ))}
                      </div>
                    )}
                    <span className="mt-0.5 text-[10px] font-bold text-blue-600 underline decoration-blue-300">변경</span>
                  </button>

                  {visibleDays.map((day) => (
                    <CalendarCell
                      key={day.dateKey}
                      day={day}
                      dayInfo={daysData[day.dateKey]}
                      weekDriverId={weekInfo.driverId}
                      members={members}
                      onSelect={setSelectedDayModal}
                    />
                  ))}
                </div>
              );
            })}
          </div>
        </section>

        <NoticeSection
          notices={notices}
          members={members}
          onAdd={handleAddNotice}
          onUpdate={handleUpdateNotice}
          onDelete={requestDeleteNotice}
        />

        <footer className="text-center py-3">
          <button
            onClick={() => setIsGuideOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 bg-white px-3.5 py-2 rounded-full border border-slate-200 shadow-2xs"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>스마트폰 홈 화면에 추가해서 어플처럼 쓰기</span>
          </button>
        </footer>
      </main>

      {selectedWeekModal && (
        <WeekModal
          key={selectedWeekModal.weekKey}
          weekKey={selectedWeekModal.weekKey}
          rangeLabel={selectedWeekModal.rangeLabel}
          members={members}
          weekInfo={weeksData[selectedWeekModal.weekKey]}
          onClose={() => setSelectedWeekModal(null)}
          onSave={handleSaveWeek}
          showToast={showToast}
          requestConfirm={requestConfirm}
        />
      )}

      {selectedDayModal && (
        <DayModal
          key={selectedDayModal.dateKey}
          day={selectedDayModal}
          members={members}
          weekDriverId={weeksData[selectedDayModal.weekKey]?.driverId}
          dayInfo={daysData[selectedDayModal.dateKey]}
          onClose={() => setSelectedDayModal(null)}
          onSetStatus={handleSetMemberDayStatus}
          onSetSubstitute={handleSetSubstituteDriver}
          onSetAll={handleSetAllForDay}
          onSaveNote={handleSaveDayNote}
          requestConfirm={requestConfirm}
        />
      )}

      {isMemberModalOpen && (
        <MemberModal
          members={members}
          onAdd={handleAddMember}
          onUpdate={handleUpdateMember}
          onDelete={requestDeleteMember}
          onClose={() => setIsMemberModalOpen(false)}
        />
      )}

      {isGuideOpen && <GuideModal onClose={() => setIsGuideOpen(false)} />}

      {isAdmin && isAdminModalOpen && (
        <AdminModal
          currentUserPin={currentUserPin}
          initialPin={currentUserPin}
          onSave={handleSaveNewUserPin}
          onClose={() => setIsAdminModalOpen(false)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}