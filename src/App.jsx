import React, { useState, useEffect, useMemo } from 'react';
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
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  collection 
} from 'firebase/firestore';
import { 
  Car, 
  Users, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Trash2, 
  Edit3, 
  Check, 
  X, 
  MessageSquare, 
  Clock, 
  MapPin, 
  Smartphone, 
  AlertCircle,
  UserCheck,
  UserX,
  Palmtree,
  Send,
  Share2,
  ShieldAlert,
  RefreshCw,
  Lock,
  KeyRound,
  LogOut,
  ShieldCheck,
  Settings
} from 'lucide-react';

// ==========================================
// 1. Firebase 초기화 (Vercel 배포 및 미리보기 호환)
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

// ==========================================
// 2. 날짜 & 월간 달력 유틸리티 함수
// ==========================================
const getMondayOfWeek = (date) => {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  monday.setHours(0, 0, 0, 0);
  return monday;
};

const formatDateKey = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatShortDate = (date) => {
  return `${date.getMonth() + 1}/${date.getDate()}`;
};

const MINUTE_OPTIONS = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

// 원형 다이얼 배치용 시간 목록(05~23시)
const CLOCK_HOUR_ITEMS = [
  '12', '13', '14', '15', '16', '17',
  '18', '19', '20', '21', '22', '23',
  '05', '06', '07', '08', '09', '10', '11'
];

const parseTimeToHourMinute = (rawTime) => {
  const str = (rawTime || '').trim();
  if (!str) {
    return { hour: '08', minute: '10' };
  }

  const isPmText = str.includes('오후') || /pm/i.test(str);
  const match = str.match(/(\d{1,2})\s*:\s*(\d{1,2})/);
  if (match) {
    let h = parseInt(match[1], 10);
    if (isPmText && h < 12) h += 12;
    if (h < 5) h = 5;
    if (h > 23) h = 23;
    const hourStr = String(h).padStart(2, '0');

    const rawMin = parseInt(match[2], 10);
    const closestMin = MINUTE_OPTIONS.reduce((prev, curr) =>
      Math.abs(parseInt(curr, 10) - rawMin) < Math.abs(parseInt(prev, 10) - rawMin) ? curr : prev
    );
    return { hour: hourStr, minute: closestMin };
  }

  const digits = str.replace(/\D/g, '');
  if (digits.length >= 3) {
    const hVal = parseInt(digits.slice(0, digits.length - 2), 10);
    const mVal = parseInt(digits.slice(-2), 10);
    let h = hVal;
    if (isPmText && h < 12) h += 12;
    if (h < 5) h = 5;
    if (h > 23) h = 23;
    const closestMin = MINUTE_OPTIONS.reduce((prev, curr) =>
      Math.abs(parseInt(curr, 10) - mVal) < Math.abs(parseInt(prev, 10) - mVal) ? curr : prev
    );
    return { hour: String(h).padStart(2, '0'), minute: closestMin };
  }

  return { hour: '08', minute: '10' };
};

const formatHourMinuteToDisplay = (hour, minute) => {
  const hNum = parseInt(hour, 10);
  const period = hNum < 12 ? '오전' : '오후';
  return `${period} ${String(hNum).padStart(2, '0')}:${minute}`;
};

const normalizeStopTime = (rawTime) => {
  const { hour, minute } = parseTimeToHourMinute(rawTime);
  return formatHourMinuteToDisplay(hour, minute);
};

// ==========================================
// 2-1. 원형 시계 다이얼 시간 선택 컴포넌트
// ==========================================
function TimeWheelPicker({ valueTime, onChangeTime, stopIndex }) {
  const { hour, minute } = parseTimeToHourMinute(valueTime);
  const [step, setStep] = useState('hour');
  const dialRef = React.useRef(null);
  const isDraggingRef = React.useRef(false);

  const dialSize = 216;
  const center = dialSize / 2;
  const labelRadius = 82;
  const handLength = 74;

  const items = step === 'hour' ? CLOCK_HOUR_ITEMS : MINUTE_OPTIONS;
  const currentValue = step === 'hour' ? hour : minute;
  const selectedIndex = Math.max(0, items.indexOf(currentValue));

  const getAngleDeg = (idx, total) => (idx / total) * 360 - 90;
  const activeAngleDeg = getAngleDeg(selectedIndex, items.length);
  const activeAngleRad = (activeAngleDeg * Math.PI) / 180;
  const handEndX = center + handLength * Math.cos(activeAngleRad);
  const handEndY = center + handLength * Math.sin(activeAngleRad);

  const applyValueAtIndex = (idx, autoAdvanceMinute = false) => {
    const clampedIdx = ((idx % items.length) + items.length) % items.length;
    const picked = items[clampedIdx];
    if (step === 'hour') {
      onChangeTime(formatHourMinuteToDisplay(picked, minute));
      if (autoAdvanceMinute) {
        setStep('minute');
      }
    } else {
      onChangeTime(formatHourMinuteToDisplay(hour, picked));
    }
  };

  const pickIndexFromPointer = (clientX, clientY) => {
    if (!dialRef.current) return null;
    const rect = dialRef.current.getBoundingClientRect();
    const x = clientX - rect.left - rect.width / 2;
    const y = clientY - rect.top - rect.height / 2;
    const dist = Math.hypot(x, y);
    if (dist < 14) return null;

    let deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const stepDeg = 360 / items.length;
    return Math.round(deg / stepDeg) % items.length;
  };

  const handlePointerDown = (e) => {
    isDraggingRef.current = true;
    const idx = pickIndexFromPointer(e.clientX, e.clientY);
    if (idx !== null) {
      applyValueAtIndex(idx, false);
    }
  };

  const handlePointerMove = (e) => {
    if (!isDraggingRef.current) return;
    const idx = pickIndexFromPointer(e.clientX, e.clientY);
    if (idx !== null) {
      applyValueAtIndex(idx, false);
    }
  };

  const handlePointerUp = (e) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    const idx = pickIndexFromPointer(e.clientX, e.clientY);
    if (idx !== null) {
      applyValueAtIndex(idx, step === 'hour');
    } else if (step === 'hour') {
      setStep('minute');
    }
  };

  const hNum = parseInt(hour, 10);
  const periodLabel = hNum < 12 ? '오전' : '오후';

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-col items-center space-y-3 select-none">
      <div className="w-full flex items-center justify-between text-[11px]">
        <span className="font-bold text-slate-600">
          {stopIndex + 1}차 출발 시간 ({periodLabel})
        </span>
        <span className="font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">
          {step === 'hour' ? '1. 시간 선택 → 분 자동이동' : '2. 분 선택'}
        </span>
      </div>

      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setStep('hour')}
          className={`w-20 h-14 rounded-2xl text-2xl font-extrabold flex items-center justify-center transition-all border ${
            step === 'hour'
              ? 'bg-blue-100 text-blue-900 border-blue-400 shadow-xs ring-2 ring-blue-500/20'
              : 'bg-slate-200/80 text-slate-700 border-slate-300/70 hover:bg-slate-200'
          }`}
        >
          {hour}
        </button>

        <span className="text-2xl font-extrabold text-slate-700">:</span>

        <button
          type="button"
          onClick={() => setStep('minute')}
          className={`w-20 h-14 rounded-2xl text-2xl font-extrabold flex items-center justify-center transition-all border ${
            step === 'minute'
              ? 'bg-indigo-100 text-indigo-900 border-indigo-400 shadow-xs ring-2 ring-indigo-500/20'
              : 'bg-slate-200/80 text-slate-700 border-slate-300/70 hover:bg-slate-200'
          }`}
        >
          {minute}
        </button>
      </div>

      <div
        ref={dialRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ width: `${dialSize}px`, height: `${dialSize}px`, touchAction: 'none' }}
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
          <line
            x1={center}
            y1={center}
            x2={handEndX}
            y2={handEndY}
            stroke={step === 'hour' ? '#2563eb' : '#4f46e5'}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle
            cx={center}
            cy={center}
            r="4.5"
            fill={step === 'hour' ? '#2563eb' : '#4f46e5'}
          />
        </svg>

        {items.map((numLabel, idx) => {
          const isSelected = idx === selectedIndex;
          const deg = getAngleDeg(idx, items.length);
          const rad = (deg * Math.PI) / 180;
          const x = center + labelRadius * Math.cos(rad);
          const y = center + labelRadius * Math.sin(rad);

          return (
            <button
              key={numLabel}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (step === 'hour') {
                  onChangeTime(formatHourMinuteToDisplay(numLabel, minute));
                  setStep('minute');
                } else {
                  onChangeTime(formatHourMinuteToDisplay(hour, numLabel));
                }
              }}
              style={{
                left: `${x}px`,
                top: `${y}px`,
                transform: 'translate(-50%, -50%)'
              }}
              className={`absolute z-20 w-8 h-8 rounded-full text-xs flex items-center justify-center transition-all ${
                isSelected
                  ? step === 'hour'
                    ? 'bg-blue-600 text-white font-extrabold shadow-md scale-110'
                    : 'bg-indigo-600 text-white font-extrabold shadow-md scale-110'
                  : 'text-slate-700 font-semibold hover:bg-blue-100/80'
              }`}
            >
              {parseInt(numLabel, 10)}
            </button>
          );
        })}
      </div>

      <div className="w-full flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => setStep('hour')}
          className={`flex-1 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
            step === 'hour'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
          }`}
        >
          시({hour}시)
        </button>
        <button
          type="button"
          onClick={() => setStep('minute')}
          className={`flex-1 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
            step === 'minute'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
          }`}
        >
          분({minute}분)
        </button>
      </div>
    </div>
  );
}

// 특정 연/월의 전체 주(Row) 배열 생성
const getMonthCalendarWeeks = (year, monthIndex) => {
  const firstDayOfMonth = new Date(year, monthIndex, 1);
  const lastDayOfMonth = new Date(year, monthIndex + 1, 0);

  let currentMonday = getMondayOfWeek(firstDayOfMonth);
  const weeks = [];
  const dayNames = ['월', '화', '수', '목', '금', '토', '일'];
  const todayKey = formatDateKey(new Date());

  while (currentMonday <= lastDayOfMonth) {
    const weekKey = formatDateKey(currentMonday);
    const days = [];

    for (let i = 0; i < 7; i++) {
      const d = new Date(currentMonday);
      d.setDate(currentMonday.getDate() + i);
      const dKey = formatDateKey(d);
      days.push({
        date: d,
        dateKey: dKey,
        dayOfMonth: d.getDate(),
        monthIndex: d.getMonth(),
        isCurrentMonth: d.getMonth() === monthIndex,
        dayName: dayNames[i],
        displayDate: formatShortDate(d),
        isToday: dKey === todayKey,
        weekKey
      });
    }

    const friday = days[4].date;
    weeks.push({
      weekKey,
      monday: new Date(currentMonday),
      rangeLabel: `${formatShortDate(currentMonday)}~${formatShortDate(friday)}`,
      days
    });

    currentMonday = new Date(currentMonday);
    currentMonday.setDate(currentMonday.getDate() + 7);
  }

  return weeks;
};

const STATUS_CONFIG = {
  ride: {
    label: '탑승',
    shortLabel: '탑승',
    pillClass: 'bg-blue-100 text-blue-800 border-blue-300',
    activeBtnClass: 'bg-blue-600 text-white border-blue-600 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-blue-50',
    dotClass: 'bg-blue-600'
  },
  absent: {
    label: '미탑승',
    shortLabel: '미탑승',
    pillClass: 'bg-red-100 text-red-800 border-red-300',
    activeBtnClass: 'bg-red-600 text-white border-red-600 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-red-50',
    dotClass: 'bg-red-600'
  },
  vacation: {
    label: '휴가',
    shortLabel: '휴가',
    pillClass: 'bg-amber-100 text-amber-900 border-amber-300',
    activeBtnClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
    inactiveBtnClass: 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50',
    dotClass: 'bg-amber-500'
  }
};

// ==========================================
// 3. 메인 앱 컴포넌트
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

  const [viewDate, setViewDate] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [includeWeekend, setIncludeWeekend] = useState(false);
  const [pinThisWeekTop, setPinThisWeekTop] = useState(true);
  const [fullViewportWidth, setFullViewportWidth] = useState(true);

  const [selectedWeekModal, setSelectedWeekModal] = useState(null);
  const [selectedDayModal, setSelectedDayModal] = useState(null);
  const [activeClockPickerStopId, setActiveClockPickerStopId] = useState(null);
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [modalDriverId, setModalDriverId] = useState('');
  const [weekStopsInput, setWeekStopsInput] = useState([
    { id: 'stop_1', time: '오전 07:40', place: '정문 앞 버스정류장' }
  ]);
  const [weekMemoInput, setWeekMemoInput] = useState('');

  const [dayNoteInput, setDayNoteInput] = useState('');

  const [newMemberName, setNewMemberName] = useState('');
  const [editingMemberId, setEditingMemberId] = useState(null);
  const [editingMemberName, setEditingMemberName] = useState('');

  const [noticeAuthor, setNoticeAuthor] = useState('');
  const [noticeContent, setNoticeContent] = useState('');
  const [editingNoticeId, setEditingNoticeId] = useState(null);
  const [editingNoticeContent, setEditingNoticeContent] = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 2600);
  };

  const handlePinSubmit = (e) => {
    e.preventDefault();
    const entered = pinInput.trim();
    if (!entered) return;

    if (entered === ADMIN_PIN) {
      setAuthRole('admin');
      setPinError('');
      setPinInput('');
      setNewPinInput(currentUserPin);
      try {
        sessionStorage.setItem('carpool_auth_role', 'admin');
      } catch {
        // 스토리지 제한 환경 무시
      }
      showToast('관리자 모드로 입장했습니다. 상단 [관리자] 버튼에서 일반 비밀번호를 변경할 수 있습니다.');
    } else if (entered === currentUserPin) {
      setAuthRole('user');
      setPinError('');
      setPinInput('');
      try {
        sessionStorage.setItem('carpool_auth_role', 'user');
      } catch {
        // 스토리지 제한 환경 무시
      }
    } else {
      setPinError('비밀번호가 일치하지 않습니다. 다시 입력해 주세요.');
      setPinInput('');
    }
  };

  const handleLockApp = () => {
    setAuthRole(null);
    setIsAdminModalOpen(false);
    setPinInput('');
    setPinError('');
    try {
      sessionStorage.removeItem('carpool_auth_role');
    } catch {
      // 스토리지 제한 환경 무시
    }
  };

  const handleSaveNewUserPin = async (e) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    const trimmed = newPinInput.trim();
    if (!trimmed) {
      showToast('새 일반 비밀번호를 입력해 주세요.');
      return;
    }
    if (trimmed === ADMIN_PIN) {
      showToast('관리자 비밀번호와 다른 비밀번호로 설정해 주세요.');
      return;
    }
    try {
      const settingsDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_settings', 'security');
      await setDoc(
        settingsDocRef,
        {
          userPin: trimmed,
          updatedAt: Date.now()
        },
        { merge: true }
      );
      setCurrentUserPin(trimmed);
      setIsAdminModalOpen(false);
      showToast(`일반 입장 비밀번호가 [${trimmed}] (으)로 변경되었습니다.`);
    } catch (err) {
      console.error('비밀번호 변경 실패:', err);
      showToast('비밀번호 저장 중 오류가 발생했습니다.');
    }
  };

  // ==========================================
  // 4. Firebase 인증 초기화
  // ==========================================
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

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // ==========================================
  // 5. Firestore 실시간 구독 & 초기 데이터 세팅
  // ==========================================
  useEffect(() => {
    if (!user) return;

    const settingsRef = collection(db, 'artifacts', appId, 'public', 'data', 'carpool_settings');
    const unsubSettings = onSnapshot(
      settingsRef,
      async (snapshot) => {
        const securityDoc = snapshot.docs.find((d) => d.id === 'security');
        if (securityDoc && securityDoc.data()?.userPin) {
          setCurrentUserPin(String(securityDoc.data().userPin));
        } else {
          await setDoc(
            doc(db, 'artifacts', appId, 'public', 'data', 'carpool_settings', 'security'),
            { userPin: DEFAULT_USER_PIN, updatedAt: Date.now() },
            { merge: true }
          );
          setCurrentUserPin(DEFAULT_USER_PIN);
        }
      },
      (err) => console.error('보안 설정 구독 오류:', err)
    );

    const membersRef = collection(db, 'artifacts', appId, 'public', 'data', 'carpool_members');
    const unsubMembers = onSnapshot(
      membersRef,
      async (snapshot) => {
        if (snapshot.empty) {
          const defaultMembers = [
            { id: 'm1', name: '김기사', order: 1, createdAt: Date.now() },
            { id: 'm2', name: '이대리', order: 2, createdAt: Date.now() + 1 },
            { id: 'm3', name: '박과장', order: 3, createdAt: Date.now() + 2 },
            { id: 'm4', name: '최주임', order: 4, createdAt: Date.now() + 3 }
          ];
          for (const m of defaultMembers) {
            await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_members', m.id), m);
          }
          const sampleNoticeId = 'notice_welcome';
          await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_notices', sampleNoticeId), {
            id: sampleNoticeId,
            author: '김기사',
            content: '좌측 [주간 당번] 칸을 눌러 그 주의 운전자를 지정하세요. 당번이 미탑승/휴가일 경우 날짜 칸이 빨간색으로 표시되며 대리기사를 지정하면 정상으로 돌아옵니다!',
            createdAt: Date.now()
          });
        } else {
          const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
          list.sort((a, b) => (a.order ?? a.createdAt ?? 0) - (b.order ?? b.createdAt ?? 0));
          setMembers(list);
        }
      },
      (err) => console.error('멤버 데이터 구독 오류:', err)
    );

    const weeksRef = collection(db, 'artifacts', appId, 'public', 'data', 'carpool_weeks');
    const unsubWeeks = onSnapshot(
      weeksRef,
      (snapshot) => {
        const map = {};
        snapshot.docs.forEach((d) => {
          map[d.id] = d.data();
        });
        setWeeksData(map);
      },
      (err) => console.error('주간 데이터 구독 오류:', err)
    );

    const daysRef = collection(db, 'artifacts', appId, 'public', 'data', 'carpool_days');
    const unsubDays = onSnapshot(
      daysRef,
      (snapshot) => {
        const map = {};
        snapshot.docs.forEach((d) => {
          map[d.id] = d.data();
        });
        setDaysData(map);
      },
      (err) => console.error('일별 데이터 구독 오류:', err)
    );

    const noticesRef = collection(db, 'artifacts', appId, 'public', 'data', 'carpool_notices');
    const unsubNotices = onSnapshot(
      noticesRef,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        setNotices(list);
      },
      (err) => console.error('전달사항 구독 오류:', err)
    );

    return () => {
      unsubSettings();
      unsubMembers();
      unsubWeeks();
      unsubDays();
      unsubNotices();
    };
  }, [user]);

  // 주간 당번 모달 오픈 시 동기화 (모달 열릴 때만 초기화하여 실시간 스냅샷 갱신 시 입력 중 덮어쓰기 방지)
  useEffect(() => {
    if (!selectedWeekModal) return;
    const info = weeksData[selectedWeekModal.weekKey] || {};
    const targetDriverId = info.driverId || members[0]?.id || '';
    const targetMember = members.find((m) => m.id === targetDriverId);

    setModalDriverId(targetDriverId);

    if (Array.isArray(info.stops) && info.stops.length > 0) {
      setWeekStopsInput(info.stops.map((s, idx) => ({
        id: s.id || `stop_${idx}_${Date.now()}`,
        time: normalizeStopTime(s.time || '오전 07:40'),
        place: s.place || ''
      })));
    } else if (info.departureTime || info.meetingPlace) {
      setWeekStopsInput([
        {
          id: `stop_legacy_${Date.now()}`,
          time: normalizeStopTime(info.departureTime || '오전 07:40'),
          place: info.meetingPlace || '정문 앞 버스정류장'
        }
      ]);
    } else if (Array.isArray(targetMember?.defaultStops) && targetMember.defaultStops.length > 0) {
      setWeekStopsInput(targetMember.defaultStops.map((s, idx) => ({
        id: `preset_${idx}_${Date.now()}`,
        time: normalizeStopTime(s.time || '오전 07:40'),
        place: s.place || ''
      })));
    } else {
      setWeekStopsInput([
        { id: `stop_init_${Date.now()}`, time: '오전 07:40', place: '정문 앞 버스정류장' }
      ]);
    }

    if (info.weeklyMemo !== undefined) {
      setWeekMemoInput(info.weeklyMemo);
    } else if (targetMember?.defaultMemo) {
      setWeekMemoInput(targetMember.defaultMemo);
    } else {
      setWeekMemoInput('');
    }
    setActiveClockPickerStopId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWeekModal]);

  // 일별 모달 오픈 시 메모 동기화
  useEffect(() => {
    if (!selectedDayModal) return;
    const info = daysData[selectedDayModal.dateKey];
    setDayNoteInput(info?.note || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDayModal?.dateKey]);

  // ==========================================
  // 6. 데이터 조작 핸들러
  // ==========================================
  const handleMoveMonth = (offset) => {
    setViewDate((prev) => {
      const nextDate = new Date(prev.year, prev.month + offset, 1);
      return { year: nextDate.getFullYear(), month: nextDate.getMonth() };
    });
  };

  const handleGoTodayMonth = () => {
    const now = new Date();
    setViewDate({ year: now.getFullYear(), month: now.getMonth() });
    setPinThisWeekTop(true);
  };

  const handleSelectModalDriver = (driverId) => {
    setModalDriverId(driverId);
    setActiveClockPickerStopId(null);
    const selectedMember = members.find((m) => m.id === driverId);

    if (selectedMember && Array.isArray(selectedMember.defaultStops) && selectedMember.defaultStops.length > 0) {
      setWeekStopsInput(
        selectedMember.defaultStops.map((s, idx) => ({
          id: `preset_${driverId}_${idx}_${Date.now()}`,
          time: normalizeStopTime(s.time || '오전 07:40'),
          place: s.place || ''
        }))
      );
      setWeekMemoInput(selectedMember.defaultMemo || '');
      showToast(`[${selectedMember.name}] 님의 이전 출발 시간·집결장소 설정을 불러왔습니다.`);
    } else {
      setWeekStopsInput([
        { id: `new_${driverId}_${Date.now()}`, time: '오전 07:40', place: '' }
      ]);
      setWeekMemoInput('');
      if (selectedMember) {
        showToast(`[${selectedMember.name}] 님의 저장된 프리셋이 없어 기본 입력란을 열었습니다.`);
      }
    }
  };

  const handleAddStopRow = () => {
    setWeekStopsInput((prev) => [
      ...prev,
      {
        id: `stop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        time: '오전 07:40',
        place: ''
      }
    ]);
  };

  const handleChangeStopRow = (stopId, field, value) => {
    setWeekStopsInput((prev) =>
      prev.map((item) => (item.id === stopId ? { ...item, [field]: value } : item))
    );
  };

  const handleRemoveStopRow = (stopId) => {
    if (weekStopsInput.length <= 1) {
      showToast('최소 1개의 출발 시간·집결장소가 필요합니다.');
      return;
    }
    setWeekStopsInput((prev) => prev.filter((item) => item.id !== stopId));
  };

  const handleSaveWeekDetails = async () => {
    if (!user || !selectedWeekModal) return;
    try {
      setActiveClockPickerStopId(null);
      const weekKey = selectedWeekModal.weekKey;
      const driverIdToSave = modalDriverId || members[0]?.id || '';

      const cleanedStops = weekStopsInput
        .map((s, idx) => ({
          id: s.id || `stop_${idx + 1}`,
          time: normalizeStopTime(s.time || '오전 07:40'),
          place: (s.place || '').trim()
        }))
        .filter((s) => s.time !== '' || s.place !== '');

      const finalStops =
        cleanedStops.length > 0
          ? cleanedStops
          : [{ id: 'stop_1', time: '오전 07:40', place: '정문 앞 버스정류장' }];

      const firstStop = finalStops[0];
      const trimmedMemo = weekMemoInput.trim();

      const weekDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_weeks', weekKey);
      await setDoc(
        weekDocRef,
        {
          driverId: driverIdToSave,
          stops: finalStops,
          departureTime: firstStop.time || '오전 07:40',
          meetingPlace: firstStop.place || '정문 앞 버스정류장',
          weeklyMemo: trimmedMemo,
          updatedAt: Date.now()
        },
        { merge: true }
      );

      if (driverIdToSave) {
        const memberDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_members', driverIdToSave);
        await updateDoc(memberDocRef, {
          defaultStops: finalStops,
          defaultMemo: trimmedMemo,
          presetUpdatedAt: Date.now()
        });
      }

      const driverObj = members.find((m) => m.id === driverIdToSave);
      setSelectedWeekModal(null);
      showToast(`[${driverObj?.name || '당번'}] 운행 설정 및 개인 프리셋이 저장되었습니다.`);
    } catch (err) {
      console.error('주간 정보 저장 실패:', err);
      showToast('저장 중 오류가 발생했습니다.');
    }
  };

  const handleSetMemberDayStatus = async (dateKey, memberId, status) => {
    if (!user) return;
    try {
      const existingDay = daysData[dateKey] || { statuses: {}, note: '', substituteDriverId: '' };
      const updatedStatuses = {
        ...(existingDay.statuses || {}),
        [memberId]: status
      };

      let nextSubId = existingDay.substituteDriverId || '';
      if (nextSubId === memberId && status !== 'ride') {
        nextSubId = '';
        showToast('대리기사가 미탑승/휴가로 변경되어 대리 지정이 해제되었습니다.');
      }

      const dayDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_days', dateKey);
      await setDoc(
        dayDocRef,
        {
          statuses: updatedStatuses,
          substituteDriverId: nextSubId,
          note: existingDay.note || '',
          updatedAt: Date.now()
        },
        { merge: true }
      );
    } catch (err) {
      console.error('상태 변경 실패:', err);
      showToast('상태 변경에 실패했습니다.');
    }
  };

  const handleSetSubstituteDriver = async (dateKey, subDriverId) => {
    if (!user) return;
    try {
      const existingDay = daysData[dateKey] || { statuses: {}, note: '', substituteDriverId: '' };
      const updatedStatuses = { ...(existingDay.statuses || {}) };

      if (subDriverId) {
        updatedStatuses[subDriverId] = 'ride';
      }

      const dayDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_days', dateKey);
      await setDoc(
        dayDocRef,
        {
          statuses: updatedStatuses,
          substituteDriverId: subDriverId || '',
          note: existingDay.note || '',
          updatedAt: Date.now()
        },
        { merge: true }
      );

      if (subDriverId) {
        const subMember = members.find((m) => m.id === subDriverId);
        showToast(`[${subMember?.name}] 님이 대리기사로 지정되어 정상 운행 상태로 복귀했습니다!`);
      } else {
        showToast('대리기사 지정이 해제되었습니다.');
      }
    } catch (err) {
      console.error('대리기사 지정 실패:', err);
      showToast('대리기사 지정 중 오류가 발생했습니다.');
    }
  };

  const handleSetAllRideForDay = async (dateKey) => {
    if (!user) return;
    try {
      const existingDay = daysData[dateKey] || { statuses: {}, note: '' };
      const updatedStatuses = {};
      members.forEach((m) => {
        updatedStatuses[m.id] = 'ride';
      });
      const dayDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_days', dateKey);
      await setDoc(
        dayDocRef,
        {
          statuses: updatedStatuses,
          substituteDriverId: '',
          note: existingDay.note || '',
          updatedAt: Date.now()
        },
        { merge: true }
      );
      showToast('전원 [탑승] 및 기본 당번 상태로 초기화되었습니다.');
    } catch (err) {
      console.error('전체 탑승 설정 실패:', err);
    }
  };

  const handleSetAllVacationForDay = async (dateKey) => {
    if (!user) return;
    try {
      const existingDay = daysData[dateKey] || { statuses: {}, note: '' };
      const updatedStatuses = {};
      members.forEach((m) => {
        updatedStatuses[m.id] = 'vacation';
      });
      const dayDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_days', dateKey);
      await setDoc(
        dayDocRef,
        {
          statuses: updatedStatuses,
          substituteDriverId: '',
          note: existingDay.note || '',
          updatedAt: Date.now()
        },
        { merge: true }
      );
      showToast('전원 [휴가] 상태로 변경되었습니다.');
    } catch (err) {
      console.error('전체 휴가 설정 실패:', err);
      showToast('전체 휴가 설정 중 오류가 발생했습니다.');
    }
  };

  const handleSaveDayNote = async (dateKey) => {
    if (!user) return;
    try {
      const existingDay = daysData[dateKey] || { statuses: {}, note: '', substituteDriverId: '' };
      const dayDocRef = doc(db, 'artifacts', appId, 'public', 'data', 'carpool_days', dateKey);
      await setDoc(
        dayDocRef,
        {
          statuses: existingDay.statuses || {},
          substituteDriverId: existingDay.substituteDriverId || '',
          note: dayNoteInput.trim(),
          updatedAt: Date.now()
        },
        { merge: true }
      );
      showToast('날짜 메모가 저장되었습니다.');
    } catch (err) {
      console.error('일별 메모 저장 실패:', err);
    }
  };

  const handleAddMember = async (e) => {
    e.preventDefault();
    if (!user || !newMemberName.trim()) return;
    try {
      const newId = `member_${Date.now()}`;
      const maxOrder = members.reduce((max, m) => Math.max(max, m.order || 0), 0);
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_members', newId), {
        id: newId,
        name: newMemberName.trim(),
        order: maxOrder + 1,
        createdAt: Date.now()
      });
      setNewMemberName('');
      showToast(`[${newMemberName.trim()}] 멤버가 추가되었습니다.`);
    } catch (err) {
      console.error('멤버 추가 실패:', err);
      showToast('멤버 추가에 실패했습니다.');
    }
  };

  const handleUpdateMember = async (memberId) => {
    if (!user || !editingMemberName.trim()) return;
    try {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_members', memberId), {
        name: editingMemberName.trim()
      });
      setEditingMemberId(null);
      setEditingMemberName('');
      showToast('멤버 이름이 수정되었습니다.');
    } catch (err) {
      console.error('멤버 수정 실패:', err);
    }
  };

  const handleDeleteMember = async (member) => {
    if (!user) return;
    if (members.length <= 1) {
      showToast('최소 1명의 멤버는 유지되어야 합니다.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_members', member.id));
      showToast(`[${member.name}] 멤버가 삭제되었습니다.`);
    } catch (err) {
      console.error('멤버 삭제 실패:', err);
    }
  };

  const handleAddNotice = async (e) => {
    e.preventDefault();
    if (!user || !noticeContent.trim()) return;
    try {
      const newId = `notice_${Date.now()}`;
      const authorName = noticeAuthor.trim() || members[0]?.name || '익명 멤버';
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_notices', newId), {
        id: newId,
        author: authorName,
        content: noticeContent.trim(),
        createdAt: Date.now()
      });
      setNoticeContent('');
      showToast('전달사항이 등록되었습니다.');
    } catch (err) {
      console.error('전달사항 등록 실패:', err);
    }
  };

  const handleUpdateNotice = async (noticeId) => {
    if (!user || !editingNoticeContent.trim()) return;
    try {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_notices', noticeId), {
        content: editingNoticeContent.trim(),
        updatedAt: Date.now()
      });
      setEditingNoticeId(null);
      setEditingNoticeContent('');
      showToast('전달사항이 수정되었습니다.');
    } catch (err) {
      console.error('전달사항 수정 실패:', err);
      showToast('전달사항 수정 중 오류가 발생했습니다.');
    }
  };

  const handleDeleteNotice = async (noticeId) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'carpool_notices', noticeId));
      showToast('전달사항이 삭제되었습니다.');
    } catch (err) {
      console.error('전달사항 삭제 실패:', err);
      showToast('전달사항 삭제 중 오류가 발생했습니다.');
    }
  };

  const calendarWeeks = useMemo(() => {
    const baseWeeks = getMonthCalendarWeeks(viewDate.year, viewDate.month);

    if (!pinThisWeekTop) {
      return baseWeeks;
    }

    const now = new Date();
    const isCurrentRealMonth =
      viewDate.year === now.getFullYear() && viewDate.month === now.getMonth();

    if (isCurrentRealMonth) {
      const startMonday = getMondayOfWeek(now);
      const weeks = [];
      const dayNames = ['월', '화', '수', '목', '금', '토', '일'];
      const todayKey = formatDateKey(now);
      const totalWeeksToShow = Math.max(baseWeeks.length, 5);

      for (let w = 0; w < totalWeeksToShow; w++) {
        const currentMonday = new Date(startMonday);
        currentMonday.setDate(startMonday.getDate() + w * 7);
        const weekKey = formatDateKey(currentMonday);
        const days = [];

        for (let i = 0; i < 7; i++) {
          const d = new Date(currentMonday);
          d.setDate(currentMonday.getDate() + i);
          const dKey = formatDateKey(d);
          days.push({
            date: d,
            dateKey: dKey,
            dayOfMonth: d.getDate(),
            monthIndex: d.getMonth(),
            isCurrentMonth: d.getMonth() === viewDate.month,
            dayName: dayNames[i],
            displayDate: formatShortDate(d),
            isToday: dKey === todayKey,
            weekKey
          });
        }

        const friday = days[4].date;
        weeks.push({
          weekKey,
          monday: new Date(currentMonday),
          rangeLabel: `${formatShortDate(currentMonday)}~${formatShortDate(friday)}`,
          days
        });
      }

      return weeks;
    }

    return baseWeeks;
  }, [viewDate.year, viewDate.month, pinThisWeekTop]);

  const thisWeekMondayKey = useMemo(() => formatDateKey(getMondayOfWeek(new Date())), []);

  const visibleDayHeaders = useMemo(
    () => (includeWeekend ? ['월', '화', '수', '목', '금', '토', '일'] : ['월', '화', '수', '목', '금']),
    [includeWeekend]
  );

  const thisWeekInfo = weeksData[thisWeekMondayKey] || {};
  const thisWeekDriver = members.find((m) => m.id === thisWeekInfo.driverId) || members[0];
  const thisWeekStops = useMemo(() => {
    if (Array.isArray(thisWeekInfo.stops) && thisWeekInfo.stops.length > 0) {
      return thisWeekInfo.stops;
    }
    return [
      {
        id: 'default_1',
        time: thisWeekInfo.departureTime || '오전 07:40',
        place: thisWeekInfo.meetingPlace || '정문 앞 버스정류장'
      }
    ];
  }, [thisWeekInfo]);

  const formatTimeAgo = (timestamp) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${m}/${d} ${hh}:${mm}`;
  };

  const getDayDriverAnalysis = (dateKey, weekKey) => {
    const weekInfo = weeksData[weekKey] || {};
    const regularDriver = members.find((m) => m.id === weekInfo.driverId) || members[0];
    const dayInfo = daysData[dateKey] || { statuses: {}, note: '', substituteDriverId: '' };
    const statuses = dayInfo.statuses || {};

    const regularDriverStatus = regularDriver ? (statuses[regularDriver.id] || 'ride') : 'ride';
    const isRegularDriverAbsent = regularDriverStatus !== 'ride';

    const substituteDriver = dayInfo.substituteDriverId
      ? members.find((m) => m.id === dayInfo.substituteDriverId)
      : null;

    const isAllVacation =
      members.length > 0 && members.every((m) => (statuses[m.id] || 'ride') === 'vacation');
    const hasAnyRider =
      members.some((m) => (statuses[m.id] || 'ride') === 'ride');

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
      regularDriverStatus,
      isRegularDriverAbsent,
      substituteDriver,
      isAllVacation,
      isDriverMissingAlert,
      activeDriver,
      sortedMembers,
      statuses,
      note: dayInfo.note || ''
    };
  };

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
      <div className="min-h-screen bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 flex items-center justify-center p-4 font-sans">
        <form
          onSubmit={handlePinSubmit}
          className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-5"
        >
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-lg">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900">우리끼리 카풀 매니저</h1>
            <p className="text-xs text-slate-500">
              멤버 전용 화면입니다. 입장 비밀번호를 입력해 주세요.
            </p>
          </div>

          <div className="space-y-2">
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value);
                  if (pinError) setPinError('');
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

  return (
    <div className="w-full min-h-screen bg-slate-100 text-slate-800 pb-16 font-sans selection:bg-blue-200 overflow-x-hidden">
      {toastMsg && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 bg-slate-900/95 text-white px-3.5 py-2.5 rounded-2xl shadow-xl text-xs sm:text-sm font-medium flex items-center gap-2 max-w-[92vw]">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <header className="w-full sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div
          className={`${
            fullViewportWidth ? 'w-full max-w-none' : 'max-w-3xl mx-auto'
          } px-2 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 transition-all`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <Car className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="font-extrabold text-sm sm:text-base text-slate-900 tracking-tight truncate">
                  우리끼리 카풀 달력
                </h1>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  실시간
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-500 truncate">
                좌측 주간당번 · 날짜 터치로 탑승/대리 설정
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isAdmin && (
              <button
                onClick={() => {
                  setNewPinInput(currentUserPin);
                  setIsAdminModalOpen(true);
                }}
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

      <main
        className={`${
          fullViewportWidth ? 'w-full max-w-none' : 'max-w-3xl mx-auto'
        } px-1.5 sm:px-4 pt-2 sm:pt-3.5 space-y-2.5 sm:space-y-3.5 transition-all`}
      >
        <section className="w-full bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 shadow-xs border border-slate-200/80 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1">
              <button
                onClick={() => handleMoveMonth(-1)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 transition-all"
                aria-label="이전 달"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1.5 px-1">
                <h2 className="font-extrabold text-base sm:text-lg text-slate-900">
                  {viewDate.year}년 {viewDate.month + 1}월
                </h2>
                <button
                  onClick={handleGoTodayMonth}
                  className="px-2 py-0.5 text-[11px] font-bold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                  오늘
                </button>
              </div>

              <button
                onClick={() => handleMoveMonth(1)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 active:scale-95 text-slate-700 transition-all"
                aria-label="다음 달"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              <button
                onClick={() => setPinThisWeekTop((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                  pinThisWeekTop
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {pinThisWeekTop ? '이번주 맨위 ON' : '날짜순 정렬'}
              </button>

              <button
                onClick={() => setFullViewportWidth((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                  fullViewportWidth
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {fullViewportWidth ? '전체폭 ON' : '중앙폭'}
              </button>

              <button
                onClick={() => setIncludeWeekend((prev) => !prev)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors ${
                  includeWeekend
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                }`}
              >
                {includeWeekend ? '평일만' : '+주말'}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-semibold pt-1.5 border-t border-slate-100">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1 text-blue-700">
                <span className="w-2 h-2 rounded-full bg-blue-600"></span>탑승
              </span>
              <span className="flex items-center gap-1 text-red-700">
                <span className="w-2 h-2 rounded-full bg-red-600"></span>미탑승
              </span>
              <span className="flex items-center gap-1 text-amber-800">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span>휴가
              </span>
            </div>
            <span className="text-[10px] text-slate-400">
              {pinThisWeekTop ? '이번 주부터 미래 일정이 연속으로 표시됩니다' : '1주~마지막주 순서로 표시됩니다'}
            </span>
          </div>
        </section>

        <section className="w-full bg-gradient-to-r from-blue-600 to-indigo-700 rounded-xl sm:rounded-2xl px-3 py-2.5 sm:px-4 sm:py-3 text-white shadow-sm flex items-center justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shrink-0 mt-0.5">
              <Car className="w-5 h-5 text-white" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-blue-100">이번 주 당번</span>
                <span className="font-extrabold text-sm sm:text-base text-white">
                  {thisWeekDriver?.name || '미지정'}
                </span>
                {thisWeekStops.length > 1 && (
                  <span className="text-[10px] font-bold bg-white/20 px-1.5 py-0.5 rounded-full text-amber-200">
                    경유 {thisWeekStops.length}곳
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {thisWeekStops.map((stop, idx) => (
                  <span
                    key={stop.id || idx}
                    className="inline-flex items-center gap-1 text-[11px] bg-black/20 px-2 py-0.5 rounded-lg text-blue-50 max-w-full truncate"
                  >
                    {thisWeekStops.length > 1 && (
                      <strong className="text-amber-300">{idx + 1}차</strong>
                    )}
                    <span className="truncate">
                      {stop.time || '시간미정'} · {stop.place || '장소미정'}
                    </span>
                  </span>
                ))}
              </div>
              {thisWeekInfo.weeklyMemo && (
                <p className="text-[11px] text-amber-200 font-medium truncate">
                  📢 {thisWeekInfo.weeklyMemo}
                </p>
              )}
            </div>
          </div>
          <button
            onClick={() =>
              setSelectedWeekModal({
                weekKey: thisWeekMondayKey,
                rangeLabel: '이번 주 운행 설정'
              })
            }
            className="px-2.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white border border-white/25 transition-colors shrink-0"
          >
            설정
          </button>
        </section>

        <section className="w-full bg-white rounded-xl sm:rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="w-full">
            <div>
              <div
                className={`grid border-b border-slate-200 bg-slate-50 text-[11px] sm:text-xs font-extrabold text-slate-600 ${
                  includeWeekend
                    ? 'grid-cols-[58px_repeat(7,minmax(0,1fr))] sm:grid-cols-[96px_repeat(7,minmax(0,1fr))]'
                    : 'grid-cols-[64px_repeat(5,minmax(0,1fr))] sm:grid-cols-[104px_repeat(5,minmax(0,1fr))]'
                }`}
              >
                <div className="py-2 px-1 text-center bg-indigo-50/80 text-indigo-900 border-r border-slate-200 flex flex-col items-center justify-center leading-tight">
                  <span>당번</span>
                  <span className="text-[9px] font-medium text-indigo-600">변경</span>
                </div>

                {visibleDayHeaders.map((dayName) => (
                  <div
                    key={dayName}
                    className={`py-2 px-0.5 text-center border-r last:border-r-0 border-slate-200 ${
                      dayName === '토'
                        ? 'text-blue-600'
                        : dayName === '일'
                        ? 'text-red-600'
                        : 'text-slate-700'
                    }`}
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div className="divide-y divide-slate-200">
                {calendarWeeks.map((week) => {
                  const weekInfo = weeksData[week.weekKey] || {};
                  const weeklyDriver =
                    members.find((m) => m.id === weekInfo.driverId) || members[0];
                  const weekStops =
                    Array.isArray(weekInfo.stops) && weekInfo.stops.length > 0
                      ? weekInfo.stops
                      : weekInfo.departureTime || weekInfo.meetingPlace
                      ? [{ id: 's0', time: weekInfo.departureTime || '', place: weekInfo.meetingPlace || '' }]
                      : [];
                  const isThisWeek = week.weekKey === thisWeekMondayKey;
                  const visibleDays = includeWeekend ? week.days : week.days.slice(0, 5);

                  return (
                    <div
                      key={week.weekKey}
                      className={`grid ${
                        includeWeekend
                          ? 'grid-cols-[58px_repeat(7,minmax(0,1fr))] sm:grid-cols-[96px_repeat(7,minmax(0,1fr))]'
                          : 'grid-cols-[64px_repeat(5,minmax(0,1fr))] sm:grid-cols-[104px_repeat(5,minmax(0,1fr))]'
                      } ${isThisWeek ? 'bg-blue-50/30' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedWeekModal({
                            weekKey: week.weekKey,
                            rangeLabel: week.rangeLabel
                          })
                        }
                        className={`p-1 sm:p-2 border-r border-slate-200 flex flex-col items-center justify-center text-center transition-all cursor-pointer group hover:bg-indigo-100/70 active:scale-[0.98] min-w-0 ${
                          isThisWeek
                            ? 'bg-indigo-50/95 border-l-4 border-l-blue-600'
                            : 'bg-slate-50/90'
                        }`}
                      >
                        <span className="text-[9px] sm:text-[10px] font-semibold text-slate-400 mb-0.5 leading-none">
                          {week.rangeLabel}
                        </span>

                        <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-xl sm:rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform my-0.5">
                          <Car className="w-5 h-5 sm:w-7 sm:h-7 stroke-[2.3]" />
                        </div>

                        <span className="font-extrabold text-[11px] sm:text-sm text-slate-900 leading-tight truncate w-full">
                          {weeklyDriver?.name || '미지정'}
                        </span>

                        {weekStops.length > 0 && (
                          <div className="mt-1 w-full space-y-0.5 hidden sm:block">
                            {weekStops.slice(0, 2).map((st, idx) => (
                              <div
                                key={st.id || idx}
                                className="text-[10px] font-semibold text-indigo-800 bg-indigo-100/80 px-1 py-0.5 rounded leading-tight truncate"
                                title={`${st.time} ${st.place}`}
                              >
                                {st.time.replace('오전 ', '')}
                                {st.place ? ` · ${st.place}` : ''}
                              </div>
                            ))}
                          </div>
                        )}

                        <span className="mt-0.5 text-[9px] sm:text-[10px] font-bold text-blue-600 underline decoration-blue-300">
                          변경
                        </span>
                      </button>

                      {visibleDays.map((day) => {
                        const analysis = getDayDriverAnalysis(day.dateKey, week.weekKey);
                        const {
                          activeDriver,
                          substituteDriver,
                          isAllVacation,
                          isDriverMissingAlert,
                          sortedMembers,
                          statuses,
                          note
                        } = analysis;

                        const cellBgClass = isDriverMissingAlert
                          ? 'bg-red-100/95 hover:bg-red-200/80 ring-2 ring-inset ring-red-500'
                          : isAllVacation
                          ? 'bg-amber-50/75 hover:bg-amber-100/70'
                          : day.isToday
                          ? 'bg-blue-50/70 hover:bg-blue-100/60 ring-2 ring-inset ring-blue-500'
                          : day.isCurrentMonth
                          ? 'bg-white hover:bg-slate-50'
                          : 'bg-slate-50/60 hover:bg-slate-100/70 opacity-75';

                        return (
                          <div
                            key={day.dateKey}
                            onClick={() => setSelectedDayModal(day)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => e.key === 'Enter' && setSelectedDayModal(day)}
                            className={`p-1 sm:p-1.5 border-r last:border-r-0 border-slate-200 min-h-[112px] sm:min-h-[136px] flex flex-col justify-between cursor-pointer transition-all min-w-0 ${cellBgClass}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center justify-between gap-0.5 mb-1">
                                <span
                                  className={`text-[11px] sm:text-xs font-extrabold px-1 py-0.5 rounded leading-none ${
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
                                  <span className="inline-flex items-center px-1 py-0.5 rounded bg-red-600 text-white text-[9px] font-extrabold leading-none">
                                    부재!
                                  </span>
                                ) : substituteDriver ? (
                                  <span className="px-1 py-0.5 rounded bg-emerald-600 text-white text-[9px] font-extrabold leading-none">
                                    대리
                                  </span>
                                ) : null}
                              </div>

                              <div className="space-y-0.5 sm:space-y-1">
                                {sortedMembers.map((member) => {
                                  const isCurrentDriver = activeDriver?.id === member.id;
                                  const statusKey = statuses[member.id] || 'ride';
                                  const stConfig = STATUS_CONFIG[statusKey] || STATUS_CONFIG.ride;

                                  if (isCurrentDriver) {
                                    return (
                                      <div
                                        key={member.id}
                                        className={`px-1 py-0.5 sm:px-1.5 sm:py-1 rounded-md border flex items-center justify-between gap-0.5 shadow-2xs min-w-0 ${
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
                                          <span className="font-extrabold text-[10px] sm:text-xs truncate leading-tight">
                                            {member.name}
                                          </span>
                                        </div>
                                        <span className="hidden sm:inline text-[9px] font-bold px-1 rounded bg-black/20 shrink-0">
                                          {isDriverMissingAlert || isAllVacation
                                            ? stConfig.shortLabel
                                            : substituteDriver
                                            ? '대리'
                                            : '당번'}
                                        </span>
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={member.id}
                                      className={`px-1 py-0.5 rounded border text-[10px] sm:text-[11px] font-bold flex items-center justify-between gap-0.5 min-w-0 leading-tight ${stConfig.pillClass}`}
                                    >
                                      <span className="truncate">{member.name}</span>
                                      <span className="hidden sm:inline text-[9px] opacity-85 shrink-0">
                                        {stConfig.shortLabel}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="mt-1 pt-0.5 border-t border-black/5">
                              {isDriverMissingAlert ? (
                                <p className="text-[9px] sm:text-[10px] font-extrabold text-red-800 text-center leading-tight">
                                  대리 지정
                                </p>
                              ) : note ? (
                                <p className="text-[9px] sm:text-[10px] text-slate-600 truncate flex items-center gap-0.5 leading-tight">
                                  <MessageSquare className="w-2.5 h-2.5 text-blue-500 shrink-0" />
                                  <span className="truncate">{note}</span>
                                </p>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white rounded-2xl p-4 shadow-xs border border-slate-200/80 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900 text-base">전달사항 & 공지</h3>
            </div>
            <span className="text-xs text-slate-400">총 {notices.length}건</span>
          </div>

          <form onSubmit={handleAddNotice} className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={noticeAuthor}
                onChange={(e) => setNoticeAuthor(e.target.value)}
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
                value={noticeContent}
                onChange={(e) => setNoticeContent(e.target.value)}
                placeholder="전달할 내용을 입력하세요 (예: 이번 주 금요일은 회식으로 각자 이동)"
                className="flex-1 px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!noticeContent.trim()}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors shrink-0"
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
                <div
                  key={notice.id}
                  className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-xs font-bold">
                        {notice.author}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {formatTimeAgo(notice.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          setEditingNoticeId(notice.id);
                          setEditingNoticeContent(notice.content);
                        }}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded-lg"
                        aria-label="수정"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteNotice(notice.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        aria-label="삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {editingNoticeId === notice.id ? (
                    <div className="flex gap-1.5 pt-1">
                      <input
                        type="text"
                        value={editingNoticeContent}
                        onChange={(e) => setEditingNoticeContent(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-blue-400 text-sm"
                      />
                      <button
                        onClick={() => handleUpdateNotice(notice.id)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                      >
                        저장
                      </button>
                      <button
                        onClick={() => setEditingNoticeId(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold"
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {notice.content}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </section>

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
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            setActiveClockPickerStopId(null);
            setSelectedWeekModal(null);
          }}
        >
          <div
            className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <span className="text-xs font-bold text-indigo-600">{selectedWeekModal.rangeLabel}</span>
                <h3 className="text-xl font-extrabold text-slate-900">주간 당번 & 운행 설정</h3>
              </div>
              <button
                onClick={() => {
                  setActiveClockPickerStopId(null);
                  setSelectedWeekModal(null);
                }}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-700">
                  1. 이 주의 카풀 당번 선택
                </label>
                <span className="text-[11px] font-medium text-blue-600">
                  선택 시 개인별 저장된 시간·장소 자동 불러오기
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {members.map((member) => {
                  const isSelected = modalDriverId === member.id;
                  const hasPreset = Array.isArray(member.defaultStops) && member.defaultStops.length > 0;

                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleSelectModalDriver(member.id)}
                      className={`p-2.5 rounded-2xl border font-bold text-sm flex flex-col items-center justify-center gap-0.5 transition-all ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 shadow-md scale-[1.01]'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <Car className={`w-4 h-4 ${isSelected ? 'text-amber-300' : 'text-slate-400'}`} />
                        <span>{member.name}</span>
                      </div>
                      <span
                        className={`text-[10px] font-medium ${
                          isSelected
                            ? 'text-blue-100'
                            : hasPreset
                            ? 'text-emerald-600'
                            : 'text-slate-400'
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
                  2. 출발 시간 및 집결 장소 ({weekStopsInput.length}곳)
                </label>
                <button
                  type="button"
                  onClick={handleAddStopRow}
                  className="px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>장소 추가</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {weekStopsInput.map((stop, idx) => (
                  <div
                    key={stop.id}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-indigo-700 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        <span>{idx + 1}차 출발 / 집결지</span>
                      </span>
                      {weekStopsInput.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveStopRow(stop.id)}
                          className="text-[11px] font-bold text-red-500 hover:text-red-700 flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>삭제</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[128px_1fr] gap-2 items-center">
                      <div>
                        <span className="block text-[10px] font-bold text-slate-500 mb-1">
                          출발 시간
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveClockPickerStopId(stop.id)}
                          className="w-full px-2.5 py-2 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-xs font-extrabold text-blue-700 flex items-center justify-between gap-1 transition-colors shadow-2xs"
                        >
                          <span className="flex items-center gap-1 truncate">
                            <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">{stop.time || '오전 07:40'}</span>
                          </span>
                          <span className="text-[10px] text-blue-500 shrink-0">선택</span>
                        </button>
                      </div>

                      <div className="relative">
                        <label className="block text-[10px] font-bold text-slate-500 mb-1">
                          집결 장소
                        </label>
                        <input
                          type="text"
                          value={stop.place}
                          onChange={(e) => handleChangeStopRow(stop.id, 'place', e.target.value)}
                          placeholder="예: ○○아파트 정문 / △△역 2번출구"
                          className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-sm font-medium text-slate-800 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                3. 주간 특이사항 메모 (선택)
              </label>
              <input
                type="text"
                value={weekMemoInput}
                onChange={(e) => setWeekMemoInput(e.target.value)}
                placeholder="예: 출발 5분 전 미리 나와주세요"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              onClick={handleSaveWeekDetails}
              className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-md transition-colors"
            >
              저장 및 당번 프리셋 업데이트
            </button>
          </div>
        </div>
      )}

      {activeClockPickerStopId && (() => {
        const targetStopIndex = weekStopsInput.findIndex((s) => s.id === activeClockPickerStopId);
        const targetStop = targetStopIndex >= 0 ? weekStopsInput[targetStopIndex] : null;
        if (!targetStop) return null;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setActiveClockPickerStopId(null)}
          >
            <div
              className="bg-white w-full max-w-xs rounded-3xl p-4 shadow-2xl border border-slate-200 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-slate-900">
                  {targetStopIndex + 1}차 출발 시간 선택
                </h4>
                <button
                  type="button"
                  onClick={() => setActiveClockPickerStopId(null)}
                  className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
                  aria-label="시간 선택 닫기"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <TimeWheelPicker
                valueTime={targetStop.time}
                stopIndex={targetStopIndex}
                onChangeTime={(nextTimeStr) =>
                  handleChangeStopRow(targetStop.id, 'time', nextTimeStr)
                }
              />

              <button
                type="button"
                onClick={() => setActiveClockPickerStopId(null)}
                className="w-full py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm transition-colors"
              >
                시간 적용 ({targetStop.time || '오전 07:40'})
              </button>
            </div>
          </div>
        );
      })()}

      {selectedDayModal && (() => {
        const analysis = getDayDriverAnalysis(selectedDayModal.dateKey, selectedDayModal.weekKey);
        const {
          regularDriver,
          substituteDriver,
          isAllVacation,
          isDriverMissingAlert,
          statuses
        } = analysis;

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSelectedDayModal(null)}
          >
            <div
              className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <span className="text-xs font-bold text-blue-600">일별 탑승 & 대리기사 관리</span>
                  <h3 className="text-xl font-extrabold text-slate-900">
                    {selectedDayModal.displayDate} ({selectedDayModal.dayName}요일)
                  </h3>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetAllVacationForDay(selectedDayModal.dateKey)}
                    className="px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-xs font-bold flex items-center gap-1"
                    title="전원 휴가로 일괄 설정"
                  >
                    <Palmtree className="w-3.5 h-3.5" />
                    <span>전체 휴가</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetAllRideForDay(selectedDayModal.dateKey)}
                    className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1"
                    title="전원 탑승 및 기본 당번으로 초기화"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>초기화</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDayModal(null)}
                    className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
                    aria-label="닫기"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div
                className={`p-3.5 rounded-2xl border transition-all space-y-2.5 ${
                  isDriverMissingAlert
                    ? 'bg-red-50 border-red-400 ring-2 ring-red-500/20'
                    : isAllVacation
                    ? 'bg-amber-50 border-amber-300'
                    : substituteDriver
                    ? 'bg-emerald-50 border-emerald-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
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
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSetSubstituteDriver(selectedDayModal.dateKey, '')}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-all ${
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
                      const isSubSelected = substituteDriver?.id === member.id;
                      return (
                        <button
                          key={member.id}
                          type="button"
                          onClick={() => handleSetSubstituteDriver(selectedDayModal.dateKey, member.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1 transition-all ${
                            isSubSelected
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
                  const currentStatus = statuses[member.id] || 'ride';
                  const isWeeklyDriver = regularDriver?.id === member.id;
                  const isSubDriver = substituteDriver?.id === member.id;

                  return (
                    <div
                      key={member.id}
                      className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-sm sm:text-base text-slate-900">
                          {member.name}
                        </span>
                        {isWeeklyDriver && (
                          <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 text-[10px] font-extrabold">
                            주간당번
                          </span>
                        )}
                        {isSubDriver && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold">
                            대리기사
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleSetMemberDayStatus(selectedDayModal.dateKey, member.id, 'ride')
                          }
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all ${
                            currentStatus === 'ride'
                              ? STATUS_CONFIG.ride.activeBtnClass
                              : STATUS_CONFIG.ride.inactiveBtnClass
                          }`}
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>탑승</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleSetMemberDayStatus(selectedDayModal.dateKey, member.id, 'absent')
                          }
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all ${
                            currentStatus === 'absent'
                              ? STATUS_CONFIG.absent.activeBtnClass
                              : STATUS_CONFIG.absent.inactiveBtnClass
                          }`}
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>미탑승</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleSetMemberDayStatus(selectedDayModal.dateKey, member.id, 'vacation')
                          }
                          className={`py-2 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1 transition-all ${
                            currentStatus === 'vacation'
                              ? STATUS_CONFIG.vacation.activeBtnClass
                              : STATUS_CONFIG.vacation.inactiveBtnClass
                          }`}
                        >
                          <Palmtree className="w-3.5 h-3.5" />
                          <span>휴가</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  이 날짜의 한줄 메모 (선택)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={dayNoteInput}
                    onChange={(e) => setDayNoteInput(e.target.value)}
                    placeholder="예: 퇴근 시 각자 이동"
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-sm focus:outline-none focus:border-blue-500"
                  />
                  <button
                    onClick={() => handleSaveDayNote(selectedDayModal.dateKey)}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shrink-0"
                  >
                    저장
                  </button>
                </div>
              </div>

              <button
                onClick={() => setSelectedDayModal(null)}
                className="w-full py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base shadow-md transition-colors"
              >
                확인 완료
              </button>
            </div>
          </div>
        );
      })()}

      {isMemberModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setIsMemberModalOpen(false)}
        >
          <div
            className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900">카풀 멤버 관리</h3>
                <p className="text-xs text-slate-500">인원이 늘어나도 제한 없이 추가할 수 있습니다.</p>
              </div>
              <button
                onClick={() => setIsMemberModalOpen(false)}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddMember} className="flex gap-2">
              <input
                type="text"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                placeholder="새 멤버 이름 입력 (예: 정사원)"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-medium focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!newMemberName.trim()}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-bold text-sm flex items-center gap-1 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>추가</span>
              </button>
            </form>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {members.map((member, idx) => (
                <div
                  key={member.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2"
                >
                  {editingMemberId === member.id ? (
                    <div className="flex-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={editingMemberName}
                        onChange={(e) => setEditingMemberName(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-blue-400 text-sm font-bold"
                        autoFocus
                      />
                      <button
                        onClick={() => handleUpdateMember(member.id)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold"
                      >
                        저장
                      </button>
                      <button
                        onClick={() => setEditingMemberId(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold"
                      >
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
                            setEditingMemberId(member.id);
                            setEditingMemberName(member.name);
                          }}
                          className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                          title="이름 수정"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleDeleteMember(member)}
                          className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          title="멤버 삭제"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>

            <button
              onClick={() => setIsMemberModalOpen(false)}
              className="w-full py-3 rounded-2xl bg-slate-800 text-white font-bold text-sm"
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {isGuideOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsGuideOpen(false)}
        >
          <div
            className="bg-white w-full max-w-sm rounded-3xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-blue-600" />
                <h3 className="font-extrabold text-slate-900 text-base">어플처럼 바로 실행하기</h3>
              </div>
              <button
                onClick={() => setIsGuideOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 text-slate-600"
              >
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

            <button
              onClick={() => setIsGuideOpen(false)}
              className="w-full py-3 rounded-2xl bg-blue-600 text-white font-bold text-sm"
            >
              확인했어요
            </button>
          </div>
        </div>
      )}

      {isAdmin && isAdminModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsAdminModalOpen(false)}
        >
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
              <button
                type="button"
                onClick={() => setIsAdminModalOpen(false)}
                className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200/80 space-y-1">
              <p className="text-[11px] font-bold text-amber-900">현재 설정된 일반 입장 비밀번호</p>
              <p className="text-lg font-extrabold text-slate-900 tracking-wider">{currentUserPin}</p>
            </div>

            <form onSubmit={handleSaveNewUserPin} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  새 일반 비밀번호 입력 (숫자/문자 모두 가능)
                </label>
                <div className="relative">
                  <Settings className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={newPinInput}
                    onChange={(e) => setNewPinInput(e.target.value)}
                    placeholder="새 일반 비밀번호 입력"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-50 border border-slate-300 text-sm font-extrabold text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  변경 즉시 모든 멤버의 로그인 화면에 실시간으로 반영됩니다.
                </p>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsAdminModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm"
                >
                  취소
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-sm"
                >
                  비밀번호 저장
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}