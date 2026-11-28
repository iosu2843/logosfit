import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { adjustWeight, routines } from '@core';
import { createRestTimer, formatRestTime, pauseRestTimer, resetRestTimer, startRestTimer, tickRestTimer, type RestTimerState } from '@core';
import { theme } from '@ui/theme';
import { equipmentTypes, exerciseLibrary, muscleGroups, dayTypeOptions, recommendedExercisesFor, type ActivityKind, type EquipmentType, type LibraryExercise, type MuscleGroup } from './exerciseLibrary';
import MuscleDiagram from './MuscleDiagram';
import CloudPanel from './CloudPanel';
import NumInput from './NumInput';
import { bestOneRepMax, countCompletedExercises, dayHasRecord, isDayCompleted, isDayStarted, personalBest, recentSessions, recordIds, recoveryWarnings, sessionSets, sessionVolume, setExerciseProgress, shiftWeeks, suggestNextWeight, suggestRestSeconds, topWeight, volumeByGroup, weekStartOf, weeklyAdherence, localKey, type SetLog, type WorkoutLog } from './workoutLog';
import { removeItem, saveItem } from './cloud';
import NutritionModule from './nutrition/NutritionModule';
import type { NutritionEntry, NutritionProfileData } from './nutrition/types';
import { readAIData } from './nutrition/store';
import PrivacySettings from './gamification/PrivacySettings';
import HomeRanking from './gamification/HomeRanking';
import GamificationModule, { UnlockToasts, playUnlockSound } from './gamification/GamificationModule';
import { buildReport, type RankEntry } from './gamification/engine';
import { readGamState, useGamState, withDate } from './gamification/store';
import type { GamCtx } from './gamification/types';

const nextWeight = adjustWeight({
  lastWeight: 40,
  lastReps: 10,
});

const navItems = ['Usuarios', 'Home', 'Calendario', 'Ejercicios', 'Progreso', 'Nutrición', 'Logros'];
const navLabels: Record<string, string> = { Home: 'Inicio' };
const navIcons: Record<string, string> = {
  Usuarios: 'nav-users',
  Home: 'nav-home',
  Calendario: 'nav-calendar',
  Ejercicios: 'nav-exercises',
  Progreso: 'nav-progress',
  Nutrición: 'nav-nutrition',
  Logros: 'nav-trophy',
};

const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, '')}`;

type CalendarExercise = { name: string; group: MuscleGroup; equipment?: EquipmentType; kind?: ActivityKind };
type TrainingDay = { name: string; type: string; exercises: CalendarExercise[] };
type RoutineClipboard = { day: TrainingDay; sourceDayIndex: number; sourceWeek: 'A' | 'B' | null };
type WeeklyRotation = { mode: 'fixed' | 'alternating'; dayModes?: Record<number, 'fixed' | 'alternating'>; anchorWeekStart: string; weekB: Record<number, TrainingDay> };

function rotationModeForDay(rotation: WeeklyRotation | undefined, dayIndex: number): 'fixed' | 'alternating' {
  return rotation?.dayModes?.[dayIndex] ?? rotation?.mode ?? 'fixed';
}
type ExerciseMetrics = { sets: number; reps: number; weight: number; level: number; duration: number; rest?: number };
type ProgressPoint = { id: string; date: string; value: number };
type ProfileProgressHistory = { bodyWeight: ProgressPoint[]; exerciseLoads: Record<string, ProgressPoint[]> };
type FitnessProfile = {
  id: string;
  name: string;
  age: string;
  sex: string;
  weight: string;
  height: string;
  goalWeight: string;
  goal: string;
  activityLevel: string;
  experience: string;
  trainingDays: string;
  limitations: string;
};
type ProfileDraft = Omit<FitnessProfile, 'id'>;

function defaultNutritionData(profile: FitnessProfile | null): NutritionProfileData {
  const bodyWeight = Number(profile?.weight);
  return {
    proteinGoalGrams: Number.isFinite(bodyWeight) && bodyWeight > 0 ? Math.round(bodyWeight * 1.6) : 130,
    waterGoalMl: 2500,
    entriesByDay: {},
  };
}

const emptyProfile: ProfileDraft = {
  name: '',
  age: '',
  sex: '',
  weight: '',
  height: '',
  goalWeight: '',
  goal: '',
  activityLevel: '',
  experience: '',
  trainingDays: '',
  limitations: '',
};

function readSavedProfiles(): FitnessProfile[] {
  try {
    const saved = JSON.parse(localStorage.getItem('fitness-profiles') ?? '[]');
    return Array.isArray(saved) ? saved.filter((profile) => profile?.id && profile?.name) : [];
  } catch {
    return [];
  }
}

function readActiveProfileId() {
  try {
    return localStorage.getItem('fitness-active-profile') ?? '';
  } catch {
    return '';
  }
}

function profileDraftFrom(profile: FitnessProfile): ProfileDraft {
  const { id, ...draft } = profile;
  return draft;
}

const trainingDays: Record<number, TrainingDay> = {
  1: {
    name: 'Lunes',
    type: 'Push',
    exercises: [
      { name: 'Press inclinado máquina', group: 'Pecho', equipment: 'Máquina' },
      { name: 'Press inclinado mancuernas', group: 'Pecho', equipment: 'Mancuernas' },
      { name: 'Aperturas máquina', group: 'Pecho', equipment: 'Máquina' },
      { name: 'Press militar', group: 'Hombros', equipment: 'Barra' },
      { name: 'Elevaciones laterales', group: 'Hombros', equipment: 'Mancuernas' },
      { name: 'Fondos', group: 'Tríceps', equipment: 'Peso corporal' },
      { name: 'Tríceps polea', group: 'Tríceps', equipment: 'Polea' },
    ],
  },
  2: {
    name: 'Martes',
    type: 'Pull',
    exercises: [
      { name: 'Jalón al pecho', group: 'Espalda', equipment: 'Polea' },
      { name: 'Remo máquina', group: 'Espalda', equipment: 'Máquina' },
      { name: 'Remo barra', group: 'Espalda', equipment: 'Barra' },
      { name: 'Face pull', group: 'Hombros', equipment: 'Polea' },
      { name: 'Curl barra', group: 'Bíceps', equipment: 'Barra' },
      { name: 'Curl mancuernas', group: 'Bíceps', equipment: 'Mancuernas' },
      { name: 'Curl inclinado', group: 'Bíceps', equipment: 'Mancuernas' },
    ],
  },
  4: {
    name: 'Jueves',
    type: 'Push',
    exercises: [
      { name: 'Press banca', group: 'Pecho', equipment: 'Barra' },
      { name: 'Press plano mancuernas', group: 'Pecho', equipment: 'Mancuernas' },
      { name: 'Cruces polea', group: 'Pecho', equipment: 'Polea' },
      { name: 'Press hombro máquina', group: 'Hombros', equipment: 'Máquina' },
      { name: 'Elevaciones laterales polea', group: 'Hombros', equipment: 'Polea' },
      { name: 'Tríceps overhead', group: 'Tríceps', equipment: 'Polea' },
      { name: 'Patada tríceps', group: 'Tríceps', equipment: 'Mancuernas' },
    ],
  },
  5: {
    name: 'Viernes',
    type: 'Piernas',
    exercises: [
      { name: 'Prensa', group: 'Cuádriceps', equipment: 'Máquina' },
      { name: 'Extensión cuádriceps', group: 'Cuádriceps', equipment: 'Máquina' },
      { name: 'Curl femoral tumbado', group: 'Isquiotibiales', equipment: 'Máquina' },
      { name: 'Curl femoral sentado', group: 'Isquiotibiales', equipment: 'Máquina' },
      { name: 'Hip thrust máquina', group: 'Glúteos', equipment: 'Máquina' },
      { name: 'Gemelos prensa', group: 'Gemelos', equipment: 'Máquina' },
      { name: 'Abducciones', group: 'Glúteos', equipment: 'Máquina' },
    ],
  },
  6: {
    name: 'Sábado',
    type: 'Pull',
    exercises: [
      { name: 'Dominadas/jalón', group: 'Espalda', equipment: 'Peso corporal' },
      { name: 'Remo polea baja', group: 'Espalda', equipment: 'Polea' },
      { name: 'Pullover máquina', group: 'Espalda', equipment: 'Máquina' },
      { name: 'Pájaros', group: 'Hombros', equipment: 'Mancuernas' },
      { name: 'Curl polea', group: 'Bíceps', equipment: 'Polea' },
      { name: 'Curl martillo', group: 'Bíceps', equipment: 'Mancuernas' },
      { name: 'Curl concentrado', group: 'Bíceps', equipment: 'Mancuernas' },
    ],
  },
};

const weekDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const editorDays = [
  { index: 1, name: 'Lunes' },
  { index: 2, name: 'Martes' },
  { index: 3, name: 'Miércoles' },
  { index: 4, name: 'Jueves' },
  { index: 5, name: 'Viernes' },
  { index: 6, name: 'Sábado' },
  { index: 0, name: 'Domingo' },
];
const weekdayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function startOfWeek(date: Date) {
  const monday = new Date(date);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}

function cloneTrainingPlan(plan: Record<number, TrainingDay>): Record<number, TrainingDay> {
  return Object.fromEntries(Object.entries(plan).map(([day, training]) => [day, {
    ...training,
    exercises: training.exercises.map((exercise) => ({ ...exercise })),
  }]));
}

function currentStreakForSchedule(
  getPlanForDate: (date: Date) => Record<number, TrainingDay>,
  log: WorkoutLog,
  today: Date,
) {
  let streak = 0;
  for (let offset = 0; offset < 400; offset += 1) {
    const date = addDays(today, -offset);
    const exercises = getPlanForDate(date)[date.getDay()]?.exercises ?? [];
    if (exercises.length === 0) continue;
    if (isDayCompleted(exercises, log[localDateKey(date)])) streak += 1;
    else if (offset > 0) break;
  }
  return streak;
}

function addDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function readSavedMetricsByProfile(): Record<string, Record<string, ExerciseMetrics>> {
  try {
    const saved = JSON.parse(localStorage.getItem('fitness-calendar-metrics-by-profile') ?? '{}');
    if (Object.keys(saved).length > 0) return saved;

    const legacyMetrics = JSON.parse(localStorage.getItem('fitness-calendar-metrics') ?? '{}');
    const legacyOwner = readActiveProfileId() || readSavedProfiles()[0]?.id || '__guest__';
    return Object.keys(legacyMetrics).length > 0 ? { [legacyOwner]: legacyMetrics } : {};
  } catch {
    return {};
  }
}

function readSavedProgressByProfile(): Record<string, Record<string, boolean>> {
  try {
    return JSON.parse(localStorage.getItem('fitness-completed-exercises-by-profile') ?? '{}');
  } catch {
    return {};
  }
}

function readProgressHistoryByProfile(): Record<string, ProfileProgressHistory> {
  try {
    return JSON.parse(localStorage.getItem('fitness-progress-history-by-profile') ?? '{}');
  } catch {
    return {};
  }
}

function readWorkoutLogByProfile(): Record<string, WorkoutLog> {
  try {
    return JSON.parse(localStorage.getItem('fitness-workout-log-by-profile') ?? '{}');
  } catch {
    return {};
  }
}

function readNutritionByProfile(): Record<string, NutritionProfileData> {
  try {
    return JSON.parse(localStorage.getItem('fitness-nutrition-by-profile') ?? '{}');
  } catch {
    return {};
  }
}

function readSavedTrainingPlansByProfile(): Record<string, Record<number, TrainingDay>> {
  try {
    return JSON.parse(localStorage.getItem('fitness-training-plans-by-profile') ?? '{}');
  } catch {
    return {};
  }
}

function readWeeklyRotationsByProfile(): Record<string, WeeklyRotation> {
  try {
    const saved = JSON.parse(localStorage.getItem('fitness-weekly-rotation-by-profile') ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function readCustomExercisesByProfile(): Record<string, LibraryExercise[]> {
  try {
    const saved = JSON.parse(localStorage.getItem('fitness-custom-exercises-by-profile') ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function exerciseKey(exercise: CalendarExercise) {
  return exercise.name;
}

function exerciseLoadKey(dayIndex: number, exerciseName: string) {
  return `${dayIndex}:${exerciseName}`;
}

function getMetrics(metrics: Record<string, ExerciseMetrics>, exercise: CalendarExercise) {
  const saved = metrics[exerciseKey(exercise)];
  return {
    sets: saved?.sets ?? 3,
    reps: saved?.reps ?? 10,
    weight: saved?.weight ?? 0,
    level: saved?.level ?? 5,
    duration: saved?.duration ?? 20,
    rest: saved?.rest ?? suggestRestSeconds(exercise.group),
    restIsCustom: saved?.rest !== undefined,
  };
}

function formatMonth(date: Date) {
  return new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(date);
}

function formatDateRange(start: Date, end: Date) {
  const sameMonth = start.getMonth() === end.getMonth();
  const startText = new Intl.DateTimeFormat('es-ES', { day: 'numeric', ...(sameMonth ? {} : { month: 'short' }) }).format(start);
  const endText = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(end);
  return `${startText} - ${endText}`;
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatProgressDate(date: string) {
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
    .format(new Date(`${date}T12:00:00`));
}

function upsertProgressPoint(points: ProgressPoint[], point: ProgressPoint) {
  const existingIndex = points.findIndex((item) => item.date === point.date);
  if (existingIndex < 0) return [...points, point].sort((first, second) => first.date.localeCompare(second.date));

  const nextPoints = [...points];
  nextPoints[existingIndex] = point;
  return nextPoints.sort((first, second) => first.date.localeCompare(second.date));
}

function ProgressLineChart({ points, unit, label, records }: { points: ProgressPoint[]; unit: string; label: string; records?: Set<string> }) {
  if (points.length === 0) {
    return <div className="progress-empty-state">Aún no hay registros para mostrar.</div>;
  }

  const width = 640;
  const height = 220;
  const padding = 34;
  const values = points.map((point) => point.value);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const valueRange = Math.max(maximum - minimum, 1);
  const coordinates = points.map((point, index) => {
    const x = points.length === 1
      ? width / 2
      : padding + (index / (points.length - 1)) * (width - padding * 2);
    const y = height - padding - ((point.value - minimum) / valueRange) * (height - padding * 2);
    return { x, y, point };
  });
  const polylinePoints = coordinates.map(({ x, y }) => `${x},${y}`).join(' ');

  return (
    <div className="progress-chart-wrap">
      <div className="progress-chart-range"><span>{minimum} {unit}</span><span>{maximum} {unit}</span></div>
      <svg className="progress-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        {[0, 1, 2].map((line) => {
          const y = padding + (line / 2) * (height - padding * 2);
          return <line key={line} x1={padding} x2={width - padding} y1={y} y2={y} className="progress-chart-gridline" />;
        })}
        {points.length > 1 && <polyline points={polylinePoints} className="progress-chart-line" />}
        {coordinates.map(({ x, y, point }) => {
          const isRecord = records?.has(point.id);
          return (
            <g key={point.id}>
              <circle cx={x} cy={y} r={isRecord ? 7 : 5} className={isRecord ? 'progress-chart-point record' : 'progress-chart-point'} />
              {isRecord && <text x={x} y={y - 12} textAnchor="middle" className="progress-chart-record">🏆 {point.value} kg</text>}
            </g>
          );
        })}
      </svg>
      <div className="progress-chart-dates"><span>{formatProgressDate(points[0].date)}</span><span>{formatProgressDate(points[points.length - 1].date)}</span></div>
    </div>
  );
}

export default function App() {
  const [activeNav, setActiveNav] = useState('Home');
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [screen, setScreen] = useState<'overview' | 'detail' | 'session'>('overview');
  const [selectedExercise, setSelectedExercise] = useState<{ name: string; sets: number; reps: number }>(() => ({
    name: routines.push[0].name,
    sets: routines.push[0].sets,
    reps: routines.push[0].reps,
  }));
  const [calendarView, setCalendarView] = useState<'week' | 'month'>('week');
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [todayDate, setTodayDate] = useState(() => new Date());
  const [sessionSetsCompleted, setSessionSetsCompleted] = useState<Record<string, number>>({});
  const [sessionSetLogs, setSessionSetLogs] = useState<Record<string, SetLog[]>>({});
  const [repsDraft, setRepsDraft] = useState<Record<string, number>>({});
  const [prNotice, setPrNotice] = useState('');
  const [restTimersByExercise, setRestTimersByExercise] = useState<Record<string, RestTimerState>>({});
  const hasRunningRestTimer = Object.values(restTimersByExercise).some((timer) => timer.isRunning);
  const [exerciseMetricsByProfile, setExerciseMetricsByProfile] = useState(readSavedMetricsByProfile);
  const [trainingPlansByProfile, setTrainingPlansByProfile] = useState(readSavedTrainingPlansByProfile);
  const [weeklyRotationsByProfile, setWeeklyRotationsByProfile] = useState(readWeeklyRotationsByProfile);
  const [progressHistoryByProfile, setProgressHistoryByProfile] = useState(readProgressHistoryByProfile);
  const [nutritionByProfile, setNutritionByProfile] = useState(readNutritionByProfile);
  const [workoutLogByProfile, setWorkoutLogByProfile] = useState(readWorkoutLogByProfile);
  const [editorDayIndex, setEditorDayIndex] = useState(1);
  const [editorPlanWeek, setEditorPlanWeek] = useState<'A' | 'B'>('A');
  const [routineClipboard, setRoutineClipboard] = useState<RoutineClipboard | null>(null);
  const [muscleFilter, setMuscleFilter] = useState<MuscleGroup | 'Todos'>('Todos');
  const [equipmentFilter, setEquipmentFilter] = useState<EquipmentType | 'Todos'>('Todos');
  const [librarySearch, setLibrarySearch] = useState('');
  const [customExercisesByProfile, setCustomExercisesByProfile] = useState(readCustomExercisesByProfile);
  const [isCustomExerciseFormOpen, setIsCustomExerciseFormOpen] = useState(false);
  const [newExerciseName, setNewExerciseName] = useState('');
  const [newExerciseGroup, setNewExerciseGroup] = useState<MuscleGroup>('Pecho');
  const [newExerciseEquipment, setNewExerciseEquipment] = useState<EquipmentType>('Sin equipo');
  const [customExerciseMessage, setCustomExerciseMessage] = useState('');
  const [progressBodyWeightDraft, setProgressBodyWeightDraft] = useState('');
  const [progressDraftProfileId, setProgressDraftProfileId] = useState('');
  const [progressExerciseName, setProgressExerciseName] = useState('');
  const [progressDayIndex, setProgressDayIndex] = useState(() => new Date().getDay());
  const [profiles, setProfiles] = useState(readSavedProfiles);
  const [activeProfileId, setActiveProfileId] = useState(readActiveProfileId);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(() => {
    const storedId = readActiveProfileId();
    return profiles.some((profile) => profile.id === storedId) ? storedId : null;
  });
  const [profileDraft, setProfileDraft] = useState<ProfileDraft>(() => {
    const activeProfile = profiles.find((profile) => profile.id === readActiveProfileId());
    return activeProfile ? profileDraftFrom(activeProfile) : emptyProfile;
  });
  const [completedByProfile, setCompletedByProfile] = useState(readSavedProgressByProfile);
  const activeProfile = profiles.find((profile) => profile.id === activeProfileId) ?? profiles[0] ?? null;
  const profileScopeId = activeProfile?.id ?? '__guest__';
  const exerciseMetrics = exerciseMetricsByProfile[profileScopeId] ?? {};
  const activeTrainingPlan = trainingPlansByProfile[profileScopeId] ?? trainingDays;
  const savedWeeklyRotation = weeklyRotationsByProfile[profileScopeId];
  const weeklyRotation: WeeklyRotation = savedWeeklyRotation ?? {
    mode: 'fixed',
    anchorWeekStart: localDateKey(startOfWeek(todayDate)),
    weekB: cloneTrainingPlan(activeTrainingPlan),
  };
  const getPlanForDate = (date: Date): Record<number, TrainingDay> => {
    const plan = { ...activeTrainingPlan };
    const anchorDate = new Date(`${weeklyRotation.anchorWeekStart}T12:00:00`);
    const weekOffset = Math.round((startOfWeek(date).getTime() - startOfWeek(anchorDate).getTime()) / (7 * 24 * 60 * 60 * 1000));
    const isWeekB = ((weekOffset % 2) + 2) % 2 === 1;
    if (!isWeekB) return plan;

    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      if (rotationModeForDay(weeklyRotation, dayIndex) !== 'alternating') continue;
      if (weeklyRotation.weekB[dayIndex]) plan[dayIndex] = weeklyRotation.weekB[dayIndex];
      else delete plan[dayIndex];
    }
    return plan;
  };
  const getPlanForProfileDate = (id: string, date: Date): Record<number, TrainingDay> => {
    const planA = trainingPlansByProfile[id] ?? trainingDays;
    const rotation = weeklyRotationsByProfile[id];
    if (!rotation) return planA;

    const plan = { ...planA };
    const anchorDate = new Date(`${rotation.anchorWeekStart}T12:00:00`);
    const weekOffset = Math.round((startOfWeek(date).getTime() - startOfWeek(anchorDate).getTime()) / (7 * 24 * 60 * 60 * 1000));
    const isWeekB = ((weekOffset % 2) + 2) % 2 === 1;
    if (!isWeekB) return plan;

    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      if (rotationModeForDay(rotation, dayIndex) !== 'alternating') continue;
      if (rotation.weekB[dayIndex]) plan[dayIndex] = rotation.weekB[dayIndex];
      else delete plan[dayIndex];
    }
    return plan;
  };
  const getWeekPlan = (weekStart: Date): Record<number, TrainingDay> => {
    const plan: Record<number, TrainingDay> = {};
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDays(weekStart, offset);
      const day = getPlanForDate(date)[date.getDay()];
      if (day) plan[date.getDay()] = day;
    }
    return plan;
  };
  const editorDayRotationMode = rotationModeForDay(weeklyRotation, editorDayIndex);
  const hasAlternatingDays = Array.from({ length: 7 }, (_, dayIndex) => rotationModeForDay(weeklyRotation, dayIndex))
    .some((mode) => mode === 'alternating');
  const editorTrainingPlan = editorDayRotationMode === 'alternating' && editorPlanWeek === 'B'
    ? weeklyRotation.weekB
    : activeTrainingPlan;
  const customExercises = customExercisesByProfile[profileScopeId] ?? [];
  const profileExerciseLibrary = [...exerciseLibrary, ...customExercises];
  const progressHistory = progressHistoryByProfile[profileScopeId] ?? { bodyWeight: [], exerciseLoads: {} };
  const workoutLog = workoutLogByProfile[profileScopeId] ?? {};
  const nutritionData = nutritionByProfile[profileScopeId] ?? defaultNutritionData(activeProfile);
  const nutritionEntriesToday = nutritionData.entriesByDay[localDateKey()] ?? [];
  const mealEntriesToday = nutritionEntriesToday.filter((entry) => entry.kind === 'meal' && entry.macros);
  const proteinToday = nutritionEntriesToday.filter((entry) => entry.kind === 'protein').reduce((total, entry) => total + entry.amount, 0)
    + mealEntriesToday.reduce((total, entry) => total + (entry.macros?.protein ?? 0), 0);
  const waterToday = nutritionEntriesToday.filter((entry) => entry.kind === 'water').reduce((total, entry) => total + entry.amount, 0);
  const caloriesToday = mealEntriesToday.reduce((total, entry) => total + (entry.macros?.calories ?? 0), 0);
  const carbohydratesToday = mealEntriesToday.reduce((total, entry) => total + (entry.macros?.carbohydrates ?? 0), 0);
  const fatToday = mealEntriesToday.reduce((total, entry) => total + (entry.macros?.fat ?? 0), 0);
  const progressDate = addDays(startOfWeek(todayDate), (progressDayIndex + 6) % 7);
  const progressDay = getPlanForDate(progressDate)[progressDayIndex];
  const editorDay = editorTrainingPlan[editorDayIndex];
  const progressExerciseOptions = progressDay?.exercises
    .filter((exercise) => exercise.kind !== 'cardio')
    .map((exercise) => exercise.name) ?? [];
  const selectedProgressExerciseName = progressExerciseOptions.includes(progressExerciseName)
    ? progressExerciseName
    : progressExerciseOptions[0] ?? '';
  const selectedProgressExercise = progressDay?.exercises.find((exercise) => exercise.name === selectedProgressExerciseName);
  const selectedProgressMetrics = selectedProgressExercise ? getMetrics(exerciseMetrics, selectedProgressExercise) : null;
  const sortedBodyWeightHistory = [...progressHistory.bodyWeight].sort((first, second) => first.date.localeCompare(second.date));
  const loggedExerciseNames = progressExerciseOptions.filter((exerciseName) =>
    (progressHistory.exerciseLoads[exerciseLoadKey(progressDayIndex, exerciseName)] ?? progressHistory.exerciseLoads[exerciseName] ?? []).length > 0,
  );
  const bodyWeightFieldValue = progressDraftProfileId === profileScopeId
    ? progressBodyWeightDraft
    : activeProfile?.weight ?? '';
  const completed = completedByProfile[profileScopeId] ?? (profileScopeId === '__guest__' ? { 'Bench Press': true } : {});
  const stats = activeProfile
    ? [
        { label: 'Peso actual', value: activeProfile.weight || '--', unit: 'kg' },
        { label: 'Altura', value: activeProfile.height || '--', unit: 'cm' },
        { label: 'Edad', value: activeProfile.age || '--', unit: 'años' },
        { label: 'Peso objetivo', value: activeProfile.goalWeight || '--', unit: 'kg' },
      ]
    : [];

  const gamToday = localDateKey(todayDate);
  const [gamState, updateGam] = useGamState(profileScopeId);
  const [toastIds, setToastIds] = useState<string[]>([]);
  const gamCtxFor = (id: string, profile: FitnessProfile | null, state = readGamState(id)): GamCtx => {
    const history = progressHistoryByProfile[id] ?? { bodyWeight: [], exerciseLoads: {} };
    const nutrition = nutritionByProfile[id] ?? defaultNutritionData(profile);
    return {
      today: gamToday,
      workoutLog: workoutLogByProfile[id] ?? {},
      plan: getPlanForProfileDate(id, new Date(`${gamToday}T12:00:00`)),
      bodyWeight: history.bodyWeight.map((point) => ({ date: point.date, value: point.value })),
      entriesByDay: nutrition.entriesByDay,
      nutrition: { recipes: readAIData(id).recipes.length, proteinGoal: nutrition.proteinGoalGrams, calorieTarget: null },
      profile: {
        name: profile?.name ?? '',
        complete: Boolean(profile && profile.name && profile.age && profile.sex && profile.weight && profile.height && profile.goal),
        weightKg: profile && Number(profile.weight) > 0 ? Number(profile.weight) : null,
      },
      state,
    };
  };
  const gamReport = useMemo(
    () => buildReport(gamCtxFor(profileScopeId, activeProfile, gamState)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profileScopeId, activeProfile, gamState, workoutLogByProfile, trainingPlansByProfile, weeklyRotationsByProfile, progressHistoryByProfile, nutritionByProfile, gamToday, activeNav],
  );
  const gamRanking = useMemo<RankEntry[]>(() => {
    if (activeNav !== 'Logros') return [];
    return profiles.map((profile) => {
      const isSelf = profile.id === profileScopeId;
      const state = isSelf ? gamState : readGamState(profile.id);
      const report = isSelf ? gamReport : buildReport(gamCtxFor(profile.id, profile, state));
      return {
        id: profile.id,
        name: profile.name || 'Sin nombre',
        visibility: state.visibility,
        hideRankings: state.hideRankings,
        logos: report.logos.total,
        muscles: Object.fromEntries(report.muscles.map((m) => [m.muscle, m.score])),
        self: isSelf,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNav, profiles, profileScopeId, gamState, gamReport]);

  useEffect(() => {
    updateGam((current) => withDate(current, 'visits', gamToday));
  }, [gamToday, updateGam]);

  useEffect(() => {
    if (activeNav === 'Progreso') updateGam((current) => withDate(current, 'charts', gamToday));
    if (activeNav === 'Logros') updateGam((current) => withDate(current, 'reportViews', gamToday));
  }, [activeNav, gamToday, updateGam]);

  useEffect(() => {
    const fresh = gamReport.newlyUnlocked;
    if (!gamState.initialized) {
      updateGam((current) => ({ ...current, initialized: true, seen: [...current.seen, ...fresh.map((item) => item.def.id)], firstSeen: { ...current.firstSeen, ...Object.fromEntries(fresh.filter((item) => item.def.undated).map((item) => [item.def.id, gamToday])) } }));
      return;
    }
    if (fresh.length === 0) return;
    setToastIds((current) => [...current, ...fresh.map((item) => item.def.id)]);
    if (gamState.sound) playUnlockSound();
    updateGam((current) => ({ ...current, seen: [...current.seen, ...fresh.map((item) => item.def.id)], firstSeen: { ...current.firstSeen, ...Object.fromEntries(fresh.filter((item) => item.def.undated).map((item) => [item.def.id, gamToday])) } }));
  }, [gamReport, gamState.initialized, gamState.sound, gamToday, updateGam]);
  useEffect(() => {
    const refreshToday = () => {
      const now = new Date();
      setTodayDate((current) => {
        if (localDateKey(current) === localDateKey(now)) return current;
        setSelectedDate((selected) => (localDateKey(selected) === localDateKey(current) ? now : selected));
        setCalendarDate((calendar) => (localDateKey(calendar) === localDateKey(current) ? now : calendar));
        setProgressDayIndex((index) => (index === current.getDay() ? now.getDay() : index));
        return now;
      });
    };
    const intervalId = window.setInterval(refreshToday, 30000);
    document.addEventListener('visibilitychange', refreshToday);
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshToday);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);

  useEffect(() => {
    if (!hasRunningRestTimer) return;
    const intervalId = window.setInterval(() => {
      setRestTimersByExercise((current) => Object.fromEntries(
        Object.entries(current).map(([name, timer]) => [name, tickRestTimer(timer)]),
      ));
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [hasRunningRestTimer]);

  const persistWorkoutLog = (update: (current: WorkoutLog) => WorkoutLog) => {
    setWorkoutLogByProfile((current) => {
      const next = { ...current, [profileScopeId]: update(current[profileScopeId] ?? {}) };
      saveItem('fitness-workout-log-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const recordLoadPoint = (date: string, dayIndex: number, exerciseName: string, weight: number) => {
    if (weight <= 0) return;
    const key = exerciseLoadKey(dayIndex, exerciseName);
    const point: ProgressPoint = { id: `load-${date}-${exerciseName}`, date, value: weight };
    setProgressHistoryByProfile((current) => {
      const profileHistory = current[profileScopeId] ?? { bodyWeight: [], exerciseLoads: {} };
      const next = {
        ...current,
        [profileScopeId]: {
          ...profileHistory,
          exerciseLoads: { ...profileHistory.exerciseLoads, [key]: upsertProgressPoint(profileHistory.exerciseLoads[key] ?? [], point) },
        },
      };
      saveItem('fitness-progress-history-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const startWorkout = () => {
    const dateKeyValue = localDateKey(selectedDate);
    const saved = workoutLog[dateKeyValue];
    const repeating = isDayCompleted(dailyExercises, saved);
    const savedExercises = repeating ? {} : saved?.exercises ?? {};
    setSessionSetsCompleted(Object.fromEntries(Object.entries(savedExercises).map(([name, entry]) => [name, entry.sets])));
    setSessionSetLogs(Object.fromEntries(Object.entries(savedExercises).map(([name, entry]) => [name, entry.setLogs ?? []])));
    setRepsDraft({});
    setPrNotice('');
    setRestTimersByExercise(Object.fromEntries(dailyExercises
      .filter((exercise) => exercise.kind !== 'cardio')
      .map((exercise) => [exercise.name, createRestTimer(getMetrics(exerciseMetrics, exercise).rest)])));
    setScreen('session');
  };

  const markWorkoutSetComplete = (exercise: CalendarExercise) => {
    if (!selectedDay) return;
    const isCardio = exercise.kind === 'cardio';
    const metrics = getMetrics(exerciseMetrics, exercise);
    const plannedSets = isCardio ? 1 : metrics.sets;
    const nextCount = Math.min(plannedSets, (sessionSetsCompleted[exercise.name] ?? 0) + 1);
    const date = localDateKey(selectedDate);
    const previousSets = sessionSetLogs[exercise.name] ?? [];
    const nextSetLogs = isCardio ? [] : [...previousSets, { weight: metrics.weight, reps: repsDraft[exercise.name] ?? metrics.reps }];
    const previousBest = isCardio ? 0 : personalBest(workoutLog, exercise.name, date);
    const topSet = nextSetLogs.reduce((best, set) => Math.max(best, set.weight), 0);
    const isRecord = !isCardio && previousBest > 0 && topSet > previousBest;

    setSessionSetsCompleted((current) => ({ ...current, [exercise.name]: nextCount }));
    setSessionSetLogs((current) => ({ ...current, [exercise.name]: nextSetLogs }));
    if (isRecord) setPrNotice(`🏆 ¡Récord personal en ${exercise.name}: ${topSet} kg (antes ${previousBest} kg)!`);

    persistWorkoutLog((current) => setExerciseProgress(current, date, selectedDay, exercise.name, {
      sets: nextCount,
      target: plannedSets,
      weight: isCardio ? 0 : topSet,
      group: exercise.group,
      setLogs: nextSetLogs,
      pr: isRecord || current[date]?.exercises[exercise.name]?.pr || undefined,
    }));
    if (!isCardio) recordLoadPoint(date, selectedDate.getDay(), exercise.name, topSet);

    if (nextCount >= plannedSets) {
      setCompletedByProfile((current) => {
        const next = { ...current, [profileScopeId]: { ...completed, [exercise.name]: true } };
        saveItem('fitness-completed-exercises-by-profile', JSON.stringify(next));
        return next;
      });
    }
  };

  const beginRestPeriod = (exercise: CalendarExercise, seconds?: number) => {
    const requestedSeconds = Math.min(600, Math.max(1, seconds ?? getMetrics(exerciseMetrics, exercise).rest));
    setRestTimersByExercise((current) => ({
      ...current,
      [exercise.name]: startRestTimer(createRestTimer(requestedSeconds)),
    }));
  };

  const updateRestTimer = (exerciseName: string, update: (timer: RestTimerState) => RestTimerState) => {
    setRestTimersByExercise((current) => ({
      ...current,
      [exerciseName]: update(current[exerciseName] ?? createRestTimer(60)),
    }));
  };

  const finishWorkout = () => {
    setRestTimersByExercise((current) => Object.fromEntries(
      Object.entries(current).map(([name, timer]) => [name, pauseRestTimer(timer)]),
    ));
    const date = localDateKey(selectedDate);
    if (Object.values(sessionSetsCompleted).some((sets) => sets > 0)) {
      persistWorkoutLog((current) => current[date] ? { ...current, [date]: { ...current[date], finishedAt: new Date().toISOString() } } : current);
    }
    setScreen('overview');
  };

  const openDetail = (exercise: CalendarExercise) => {
    const metrics = getMetrics(exerciseMetrics, exercise);
    setSelectedExercise({ name: exercise.name, sets: metrics.sets, reps: metrics.reps });
    setScreen('detail');
  };

  const toggleExercise = () => {
    setCompletedByProfile((current) => {
      const next = {
        ...current,
        [profileScopeId]: {
          ...completed,
          [selectedExercise.name]: !completed[selectedExercise.name],
        },
      };
      saveItem('fitness-completed-exercises-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const updateNutritionData = (update: (current: NutritionProfileData) => NutritionProfileData) => {
    setNutritionByProfile((current) => {
      const updatedProfileData = update(current[profileScopeId] ?? defaultNutritionData(activeProfile));
      const next = { ...current, [profileScopeId]: updatedProfileData };
      saveItem('fitness-nutrition-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const addNutritionEntries = (date: string, entries: NutritionEntry[]) => {
    if (entries.length === 0) return;
    updateNutritionData((current) => ({
      ...current,
      entriesByDay: { ...current.entriesByDay, [date]: [...(current.entriesByDay[date] ?? []), ...entries] },
    }));
  };

  const removeNutritionEntry = (date: string, id: string) => {
    updateNutritionData((current) => ({
      ...current,
      entriesByDay: { ...current.entriesByDay, [date]: (current.entriesByDay[date] ?? []).filter((entry) => entry.id !== id) },
    }));
  };
  const updateNutritionGoal = (goal: 'proteinGoalGrams' | 'waterGoalMl', value: number) => {
    if (!Number.isFinite(value) || value < 1) return;
    updateNutritionData((current) => ({ ...current, [goal]: value }));
  };

  const recordBodyWeight = () => {
    const value = Number(bodyWeightFieldValue);
    if (!Number.isFinite(value) || value <= 0) return;
    const point: ProgressPoint = { id: `body-${Date.now()}`, date: localDateKey(), value };

    setProgressHistoryByProfile((current) => {
      const profileHistory = current[profileScopeId] ?? { bodyWeight: [], exerciseLoads: {} };
      const next = {
        ...current,
        [profileScopeId]: {
          ...profileHistory,
          bodyWeight: upsertProgressPoint(profileHistory.bodyWeight, point),
        },
      };
      saveItem('fitness-progress-history-by-profile', JSON.stringify(next));
      return next;
    });
    setProgressBodyWeightDraft(String(value));
    setProgressDraftProfileId(profileScopeId);

    if (activeProfile) {
      const nextProfiles = profiles.map((profile) => profile.id === activeProfile.id ? { ...profile, weight: String(value) } : profile);
      setProfiles(nextProfiles);
      saveItem('fitness-profiles', JSON.stringify(nextProfiles));
    }
  };

  const recordExerciseLoad = () => {
    if (!selectedProgressExercise || !selectedProgressMetrics) return;
    const key = exerciseLoadKey(progressDayIndex, selectedProgressExercise.name);
    const point: ProgressPoint = {
      id: `load-${Date.now()}`,
      date: localDateKey(),
      value: selectedProgressMetrics.weight,
    };

    setProgressHistoryByProfile((current) => {
      const profileHistory = current[profileScopeId] ?? { bodyWeight: [], exerciseLoads: {} };
      const currentExercisePoints = profileHistory.exerciseLoads[key] ?? [];
      const next = {
        ...current,
        [profileScopeId]: {
          ...profileHistory,
          exerciseLoads: {
            ...profileHistory.exerciseLoads,
            [key]: upsertProgressPoint(currentExercisePoints, point),
          },
        },
      };
      saveItem('fitness-progress-history-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const updateProfileField = (field: keyof ProfileDraft, value: string) => {
    setProfileDraft((current) => ({ ...current, [field]: value }));
  };

  const selectProfile = (profileId: string) => {
    const profile = profiles.find((item) => item.id === profileId);
    if (!profile) return;

    setActiveProfileId(profile.id);
    setEditingProfileId(profile.id);
    setProfileDraft(profileDraftFrom(profile));
    setProgressDraftProfileId('');
    setProgressExerciseName('');
    saveItem('fitness-active-profile', profile.id);
  };

  const startNewProfile = () => {
    setEditingProfileId(null);
    setProfileDraft({ ...emptyProfile });
  };

  const saveProfile = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const profile: FitnessProfile = {
      ...profileDraft,
      id: editingProfileId ?? `profile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    const nextProfiles = editingProfileId
      ? profiles.map((item) => (item.id === editingProfileId ? profile : item))
      : [...profiles, profile];

    setProfiles(nextProfiles);
    setActiveProfileId(profile.id);
    setEditingProfileId(profile.id);
    setProfileDraft(profileDraftFrom(profile));
    setProgressDraftProfileId('');
    saveItem('fitness-profiles', JSON.stringify(nextProfiles));
    saveItem('fitness-active-profile', profile.id);
  };

  const deleteProfile = () => {
    if (!editingProfileId) return;
    const nextProfiles = profiles.filter((profile) => profile.id !== editingProfileId);
    const nextActiveProfile = nextProfiles[0] ?? null;

    setProfiles(nextProfiles);
    setActiveProfileId(nextActiveProfile?.id ?? '');
    setEditingProfileId(nextActiveProfile?.id ?? null);
    setProfileDraft(nextActiveProfile ? profileDraftFrom(nextActiveProfile) : { ...emptyProfile });
    setProgressDraftProfileId('');
    setProgressExerciseName('');
    saveItem('fitness-profiles', JSON.stringify(nextProfiles));
    if (nextActiveProfile) {
      saveItem('fitness-active-profile', nextActiveProfile.id);
    } else {
      removeItem('fitness-active-profile');
    }
  };

  const currentTitle = activeNav === 'Progreso' ? 'Progreso' : activeNav === 'Nutrición' ? 'Nutrición' : activeNav === 'Logros' ? 'Logros' : 'Inicio';
  const weekStart = startOfWeek(calendarDate);
  const visibleWeek = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const monthStart = new Date(calendarDate.getFullYear(), calendarDate.getMonth(), 1);
  const monthGridStart = startOfWeek(monthStart);
  const visibleMonth = Array.from({ length: 42 }, (_, index) => addDays(monthGridStart, index));
  const selectedDay = getPlanForDate(selectedDate)[selectedDate.getDay()];
  const dailyExercises = selectedDay?.exercises ?? [];
  const selectedDayLog = workoutLog[localDateKey(selectedDate)];
  const completedDailyExercises = countCompletedExercises(dailyExercises, selectedDayLog);
  const selectedDayCompleted = isDayCompleted(dailyExercises, selectedDayLog);
  const dayStatus = (date: Date): 'done' | 'partial' | 'none' => {
    const planned = getPlanForDate(date)[date.getDay()]?.exercises ?? [];
    const log = workoutLog[localDateKey(date)];
    if (isDayCompleted(planned, log)) return 'done';
    return isDayStarted(log) ? 'partial' : 'none';
  };
  const trainingHistory = recentSessions(workoutLog, 10);
  const thisWeekAdherence = weeklyAdherence(getWeekPlan(weekStartOf(todayDate)), workoutLog, weekStartOf(todayDate));
  const streak = currentStreakForSchedule(getPlanForDate, workoutLog, todayDate);
  const adherenceWeeks = Array.from({ length: 6 }, (_, index) => {
    const start = shiftWeeks(weekStartOf(todayDate), index - 5);
    return { start, ...weeklyAdherence(getWeekPlan(start), workoutLog, start) };
  });
  const yesterday = addDays(selectedDate, -1);
  const recoveryPlan = {
    ...getPlanForDate(selectedDate),
    [yesterday.getDay()]: getPlanForDate(yesterday)[yesterday.getDay()],
  };
  const recoveryAlerts = recoveryWarnings(recoveryPlan, workoutLog, selectedDate, todayDate);
  const recordCount = Object.values(workoutLog).filter((day) => dayHasRecord(day)).length;
  const volumeKeyTo = localKey(todayDate);
  const volumeKeyFrom = localKey(shiftWeeks(todayDate, -1));
  const groupVolume = Object.entries(volumeByGroup(workoutLog, volumeKeyFrom, volumeKeyTo)).sort((first, second) => second[1].volume - first[1].volume);
  const strengthEstimates = [...new Set(Object.values(workoutLog).flatMap((day) => Object.keys(day.exercises)))]
    .map((name) => ({ name, oneRm: bestOneRepMax(workoutLog, name), top: Math.max(0, ...Object.values(workoutLog).map((day) => day.exercises[name] ? topWeight(day.exercises[name]) : 0)) }))
    .filter((item) => item.oneRm > 0)
    .sort((first, second) => second.oneRm - first.oneRm);
  const completedSessionCount = Object.entries(workoutLog).filter(([date, log]) => {
    const loggedDate = new Date(`${date}T12:00:00`);
    return isDayCompleted(getPlanForDate(loggedDate)[loggedDate.getDay()]?.exercises ?? [], log);
  }).length;
  const plannedDailySets = dailyExercises
    .filter((exercise) => exercise.kind !== 'cardio')
    .reduce((total, exercise) => total + getMetrics(exerciseMetrics, exercise).sets, 0);
  const dailySummaryStats = [
    { label: 'Sesión', value: selectedDay?.type ?? 'Descanso' },
    { label: 'Ejercicios', value: String(dailyExercises.length) },
    { label: 'Series previstas', value: String(plannedDailySets) },
    { label: 'Completados', value: selectedDay ? `${completedDailyExercises}/${dailyExercises.length}` : '—' },
  ];
  const nextWorkout = Array.from({ length: 8 }, (_, index) => {
    const date = addDays(todayDate, index);
    return { date, offset: index, day: getPlanForDate(date)[date.getDay()] };
  }).find(({ date, offset, day }) => day?.exercises.length && (offset > 0 || !isDayCompleted(day.exercises, workoutLog[localDateKey(date)])));
  const nextWorkoutDateLabel = nextWorkout
    ? nextWorkout.offset === 0
      ? 'Hoy'
      : nextWorkout.offset === 1
        ? 'Mañana'
        : new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }).format(nextWorkout.date)
    : '';
  const nextWorkoutIsToday = nextWorkout?.offset === 0 && localDateKey(selectedDate) === localDateKey(todayDate);
  const nextWorkoutProgress = nextWorkout?.offset === 0 ? countCompletedExercises(nextWorkout.day.exercises, workoutLog[localDateKey(nextWorkout.date)]) : 0;
  const todayDone = isDayCompleted(getPlanForDate(todayDate)[todayDate.getDay()]?.exercises ?? [], workoutLog[localDateKey(todayDate)]);
  const sidebarSuggestion = (() => {
    const candidates = [...(nextWorkout?.day.exercises ?? []), ...(selectedDay?.exercises ?? [])].filter((exercise) => exercise.kind !== 'cardio');
    for (const exercise of candidates) {
      const suggestion = suggestNextWeight(workoutLog, exercise, getMetrics(exerciseMetrics, exercise), '9999-12-31');
      if (suggestion) return { exerciseName: exercise.name, ...suggestion };
    }
    return null;
  })();

  const groupedLibrary = muscleGroups
    .filter((group) => muscleFilter === 'Todos' || group === muscleFilter)
    .map((group) => ({
      group,
      exercises: profileExerciseLibrary.filter((exercise) => {
        const searchMatch = exercise.name.toLocaleLowerCase('es').includes(librarySearch.trim().toLocaleLowerCase('es'));
        const equipmentMatch = equipmentFilter === 'Todos' || exercise.equipment === equipmentFilter;
        return exercise.group === group && searchMatch && equipmentMatch;
      }),
    }))
    .filter(({ exercises }) => exercises.length > 0);

  const saveRotationSettings = (settings: WeeklyRotation) => {
    const next = { ...weeklyRotationsByProfile, [profileScopeId]: settings };
    setWeeklyRotationsByProfile(next);
    saveItem('fitness-weekly-rotation-by-profile', JSON.stringify(next));
  };

  const changeDayRotationMode = (dayIndex: number, mode: WeeklyRotation['mode']) => {
    const settings = savedWeeklyRotation ?? {
      mode: 'fixed' as const,
      anchorWeekStart: localDateKey(startOfWeek(todayDate)),
      weekB: cloneTrainingPlan(activeTrainingPlan),
    };
    const dayModes = Object.fromEntries(
      Array.from({ length: 7 }, (_, index) => [index, rotationModeForDay(settings, index)]),
    ) as Record<number, WeeklyRotation['mode']>;
    const weekB = { ...(settings.weekB ?? cloneTrainingPlan(activeTrainingPlan)) };
    if (mode === 'alternating' && !weekB[dayIndex] && activeTrainingPlan[dayIndex]) {
      weekB[dayIndex] = activeTrainingPlan[dayIndex];
    }
    saveRotationSettings({ ...settings, dayModes: { ...dayModes, [dayIndex]: mode }, weekB });
    setEditorPlanWeek('A');
  };

  const changeRotationStart = (dateValue: string) => {
    if (!dateValue) return;
    const date = new Date(`${dateValue}T12:00:00`);
    saveRotationSettings({ ...weeklyRotation, anchorWeekStart: localDateKey(startOfWeek(date)) });
  };

  const saveEditorPlan = (nextPlan: Record<number, TrainingDay>) => {
    if (editorDayRotationMode === 'alternating' && editorPlanWeek === 'B') {
      saveRotationSettings({ ...weeklyRotation, weekB: nextPlan });
      return;
    }
    const nextByProfile = { ...trainingPlansByProfile, [profileScopeId]: nextPlan };
    setTrainingPlansByProfile(nextByProfile);
    saveItem('fitness-training-plans-by-profile', JSON.stringify(nextByProfile));
  };

  const saveTrainingDay = (dayIndex: number, exercises: CalendarExercise[], type?: string) => {
    const nextPlan = { ...editorTrainingPlan };
    if (exercises.length === 0 && !type) {
      delete nextPlan[dayIndex];
    } else {
      const previousDay = nextPlan[dayIndex];
      nextPlan[dayIndex] = {
        name: previousDay?.name ?? weekdayNames[dayIndex],
        type: type ?? previousDay?.type ?? 'Personalizado',
        exercises,
      };
    }
    saveEditorPlan(nextPlan);
    updateGam((current) => withDate(current, 'routineEdits', gamToday));
  };

  const changeDayType = (type: string) => {
    saveTrainingDay(editorDayIndex, editorDay?.exercises ?? [], type);
  };

  const copyRoutineToClipboard = () => {
    if (!editorDay) return;
    setRoutineClipboard({
      day: {
        name: editorDay.name,
        type: editorDay.type,
        exercises: editorDay.exercises.map((exercise) => ({ ...exercise })),
      },
      sourceDayIndex: editorDayIndex,
      sourceWeek: editorDayRotationMode === 'alternating' ? editorPlanWeek : null,
    });
  };

  const pasteRoutineFromClipboard = () => {
    if (!routineClipboard) return;
    saveTrainingDay(
      editorDayIndex,
      routineClipboard.day.exercises.map((exercise) => ({ ...exercise })),
      routineClipboard.day.type,
    );
  };

  const addLibraryExercise = (exercise: LibraryExercise) => {
    const currentExercises = editorDay?.exercises ?? [];
    if (currentExercises.some((item) => item.name === exercise.name)) return;
    saveTrainingDay(editorDayIndex, [...currentExercises, exercise]);
  };

  const createCustomExercise = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newExerciseName.trim();
    if (!name) {
      setCustomExerciseMessage('Escribe el nombre del ejercicio.');
      return;
    }
    const duplicate = profileExerciseLibrary.some((exercise) => exercise.name.trim().toLocaleLowerCase('es') === name.toLocaleLowerCase('es'));
    if (duplicate) {
      setCustomExerciseMessage('Ya existe un ejercicio con ese nombre.');
      return;
    }
    const newExercise: LibraryExercise = {
      name,
      group: newExerciseGroup,
      equipment: newExerciseEquipment,
      kind: newExerciseGroup === 'Cardio' ? 'cardio' : 'strength',
    };
    const next = { ...customExercisesByProfile, [profileScopeId]: [...customExercises, newExercise] };
    setCustomExercisesByProfile(next);
    saveItem('fitness-custom-exercises-by-profile', JSON.stringify(next));
    setNewExerciseName('');
    setCustomExerciseMessage(`“${name}” se añadió al repertorio.`);
  };

  const removePlanExercise = (exerciseName: string) => {
    saveTrainingDay(editorDayIndex, (editorDay?.exercises ?? []).filter((item) => item.name !== exerciseName));
  };

  const changeExerciseMetric = (exercise: CalendarExercise, field: keyof ExerciseMetrics, value: number) => {
    const key = exerciseKey(exercise);
    setExerciseMetricsByProfile((current) => {
      const next = {
        ...current,
        [profileScopeId]: {
          ...exerciseMetrics,
          [key]: { sets: getMetrics(exerciseMetrics, exercise).sets, reps: getMetrics(exerciseMetrics, exercise).reps, weight: getMetrics(exerciseMetrics, exercise).weight, level: getMetrics(exerciseMetrics, exercise).level, duration: getMetrics(exerciseMetrics, exercise).duration, rest: exerciseMetrics[key]?.rest, [field]: value },
        },
      };
      saveItem('fitness-calendar-metrics-by-profile', JSON.stringify(next));
      return next;
    });
  };

  const changeCalendarDate = (amount: number) => {
    const nextDate = calendarView === 'week'
      ? addDays(calendarDate, amount * 7)
      : new Date(calendarDate.getFullYear(), calendarDate.getMonth() + amount, 1);
    setCalendarDate(nextDate);
    setSelectedDate(nextDate);
    setProgressDayIndex(nextDate.getDay());
    setProgressExerciseName('');
  };

  const openCalendarDate = (date: Date) => {
    setSelectedDate(date);
    setCalendarDate(date);
    setProgressDayIndex(date.getDay());
    setProgressExerciseName('');
  };

  const renderCalendarExercise = (exercise: CalendarExercise) => {
    const metrics = getMetrics(exerciseMetrics, exercise);
    return (
      <article className="calendar-exercise" key={exercise.name}>
        <MuscleDiagram exercise={exercise} />
        <div className="calendar-exercise-info">
          <span className="exercise-group">{exercise.group}</span>
          <h3>{exercise.name}</h3>
          <div className="exercise-inputs">
            {exercise.kind === 'cardio' ? (
              <>
                <label>
                  Nivel <span>1-10</span>
                  <NumInput aria-label={`Nivel de cardio para ${exercise.name}`} min="1" max="10" value={metrics.level} onChange={(event) => changeExerciseMetric(exercise, 'level', Math.min(10, Math.max(1, Number(event.target.value))))} />
                </label>
                <label>
                  Tiempo <span>min</span>
                  <NumInput aria-label={`Tiempo de cardio para ${exercise.name}`} min="1" max="300" value={metrics.duration} onChange={(event) => changeExerciseMetric(exercise, 'duration', Math.max(1, Number(event.target.value)))} />
                </label>
              </>
            ) : (
              <>
                <label>
                  Series
                  <NumInput aria-label={`Series para ${exercise.name}`} min="1" max="20" value={metrics.sets} onChange={(event) => changeExerciseMetric(exercise, 'sets', Math.max(1, Number(event.target.value)))} />
                </label>
                <label>
                  Reps
                  <NumInput aria-label={`Repeticiones para ${exercise.name}`} min="1" max="100" value={metrics.reps} onChange={(event) => changeExerciseMetric(exercise, 'reps', Math.max(1, Number(event.target.value)))} />
                </label>
                <label>
                  Peso <span>kg</span>
                  <NumInput aria-label={`Peso en kilogramos para ${exercise.name}`} min="0" max="999" step="0.5" value={metrics.weight} onChange={(event) => changeExerciseMetric(exercise, 'weight', Math.max(0, Number(event.target.value)))} />
                </label>
              </>
            )}
          </div>
          {exercise.kind !== 'cardio' && (
            <button className="exercise-detail-link" type="button" onClick={() => openDetail(exercise)}>Ver detalle</button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className={`app-shell ${sidebarExpanded ? '' : 'sidebar-collapsed'}`} style={{ background: theme.bg, color: theme.text }}>
      <aside className="sidebar-card" style={{ background: theme.card }}>
        <div className="brand-row">
          <button aria-label="Ir al inicio" className="brand-home" title="Ir al inicio" type="button" onClick={() => setActiveNav('Inicio')}>
          <img
            alt="Emblema de LOGOSFIT"
            className="brand-logo"
            src={asset('logosfit-mark.png')}
          />
          <div className="brand-copy">
            <h2>LOGOSFIT</h2>
            <small>Training & Performance</small>
          </div>
          <span className="brand-wordmark" aria-hidden="true">LOGOSFIT</span>
          </button>
          <button
            aria-label={sidebarExpanded ? 'Contraer menú lateral' : 'Expandir menú lateral'}
            aria-expanded={sidebarExpanded}
            aria-controls="main-sidebar-menu"
            className="sidebar-toggle"
            title={sidebarExpanded ? 'Contraer menú' : 'Expandir menú'}
            onClick={() => setSidebarExpanded((expanded) => !expanded)}
            type="button"
          >
            <span aria-hidden="true">{sidebarExpanded ? '‹' : '☰'}</span>
          </button>
        </div>

        <div className="profile-switcher" style={{ background: '#121212' }}>
          <p className="eyebrow muted">Perfil activo</p>
          {activeProfile ? (
            <select
              aria-label="Seleccionar usuario activo"
              className="profile-select"
              value={activeProfile.id}
              onChange={(event) => selectProfile(event.target.value)}
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>{profile.name}</option>
              ))}
            </select>
          ) : (
            <p className="profile-empty-label">Sin perfil</p>
          )}
          <button className="profile-manage-button" type="button" onClick={() => setActiveNav('Usuarios')}>
            {activeProfile ? 'Gestionar usuarios' : 'Crear usuario'}
          </button>
        </div>

        <nav className="nav-list" id="main-sidebar-menu" aria-label="Navegación principal">
          {navItems.map((item) => (
            <button
              key={item}
              className={`nav-item ${activeNav === item ? 'active' : ''}`}
              aria-label={navLabels[item] ?? item}
              title={navLabels[item] ?? item}
              onClick={() => {
                setActiveNav(item);
                setScreen('overview');
                if (item === 'Home') {
                  setSelectedDate(new Date());
                  setCalendarDate(new Date());
                  setProgressDayIndex(new Date().getDay());
                }
                if (window.matchMedia('(max-width: 900px)').matches) {
                  setSidebarExpanded(false);
                }
              }}
              type="button"
            >
              <svg className="nav-item-icon" aria-hidden="true" width="20" height="20">
                <use href={`${asset('nav-icons.svg')}#${navIcons[item]}`} />
              </svg>
              <span className="nav-item-label">{navLabels[item] ?? item}</span>
            </button>
          ))}
        </nav>

        <div className="mini-card" style={{ background: '#121212' }}>
          <p className="eyebrow muted">Próxima carga</p>
          <h3>{sidebarSuggestion ? sidebarSuggestion.weight : nextWeight} kg</h3>
          <small>{sidebarSuggestion ? `${sidebarSuggestion.exerciseName}: ${sidebarSuggestion.reason}` : 'Aumento sugerido según la última sesión'}</small>
        </div>
      </aside>

      <UnlockToasts
        items={gamReport.achievements.filter((item) => toastIds.includes(item.def.id))}
        onDismiss={(id) => setToastIds((current) => current.filter((x) => x !== id))}
      />
      <main className="main-panel">
        {screen === 'session' ? (
          <section className="session-screen">
            <header className="session-header">
              <div>
                <p className="eyebrow">Sesión en curso · {activeProfile?.name ?? 'Perfil local'}</p>
                <h1>{selectedDay ? `${selectedDay.name} · ${selectedDay.type}` : 'Entrenamiento'}</h1>
                <p>{new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate)}</p>
              </div>
              <div className="session-header-actions">
                <button className="ghost-btn" type="button" onClick={() => setScreen('overview')}>Volver</button>
                <button className="primary-btn" type="button" onClick={finishWorkout}>Terminar sesión</button>
              </div>
            </header>

            {prNotice && <div className="pr-banner" role="status">{prNotice}</div>}
            {recoveryAlerts.length > 0 && <div className="recovery-alert" role="alert">{recoveryAlerts.map((message) => <p key={message}>⚠️ {message}</p>)}</div>}
            {selectedDay?.exercises.length ? (
              <div className="session-layout">
                <section className="session-exercise-list">
                  {selectedDay.exercises.map((exercise) => {
                    const metrics = getMetrics(exerciseMetrics, exercise);
                    const completedSets = sessionSetsCompleted[exercise.name] ?? 0;
                    const targetSets = exercise.kind === 'cardio' ? 1 : metrics.sets;
                    const isComplete = completedSets >= targetSets;
                    return (
                      <article className={`session-exercise ${isComplete ? 'complete' : ''}`} key={exercise.name}>
                        <div className="session-exercise-heading">
                          <MuscleDiagram exercise={exercise} size="sm" />
                          <div className="session-exercise-title">
                            <span className="exercise-group">{exercise.group}</span>
                            <h2>{exercise.name}</h2>
                            <small>{exercise.equipment ?? 'Peso corporal'} · {isComplete ? 'Completado' : `${completedSets}/${targetSets} series`}</small>
                          </div>
                          <span className={`status-pill ${isComplete ? 'done' : ''}`}>{isComplete ? 'Hecho' : 'Pendiente'}</span>
                        </div>

                        {exercise.kind === 'cardio' ? (
                          <div className="session-cardio-metrics">
                            <label>Nivel 1-10<NumInput aria-label={`Nivel de ${exercise.name}`} min="1" max="10" value={metrics.level} onChange={(event) => changeExerciseMetric(exercise, 'level', Math.min(10, Math.max(1, Number(event.target.value))))} /></label>
                            <label>Tiempo min<NumInput aria-label={`Tiempo de ${exercise.name}`} min="1" max="300" value={metrics.duration} onChange={(event) => changeExerciseMetric(exercise, 'duration', Math.max(1, Number(event.target.value)))} /></label>
                          </div>
                        ) : (
                          <div className="session-strength-metrics">
                            <span>{metrics.sets} series · {metrics.reps} reps planificadas</span>
                            {(() => {
                              const suggestion = suggestNextWeight(workoutLog, exercise, metrics, localDateKey(selectedDate));
                              if (!suggestion || suggestion.weight === metrics.weight) return null;
                              return (
                                <div className="weight-suggestion">
                                  <span>💡 Sugerido: <strong>{suggestion.weight} kg</strong> · {suggestion.reason}</span>
                                  <button type="button" onClick={() => changeExerciseMetric(exercise, 'weight', suggestion.weight)}>Aplicar</button>
                                </div>
                              );
                            })()}
                            <label>
                              Reps realizadas (próxima serie)
                              <NumInput aria-label={`Repeticiones realizadas en ${exercise.name}`} min="1" max="100" value={repsDraft[exercise.name] ?? metrics.reps} onChange={(event) => setRepsDraft((current) => ({ ...current, [exercise.name]: Math.max(0, Number(event.target.value)) }))} />
                            </label>
                            <label>
                              Descanso {metrics.restIsCustom ? '' : `(sugerido para ${exercise.group})`}
                              <span className="session-weight-input"><NumInput aria-label={`Descanso de ${exercise.name}`} min="10" max="600" step="15" value={metrics.rest} onChange={(event) => changeExerciseMetric(exercise, 'rest', Math.min(600, Math.max(0, Number(event.target.value))))} /><small>s</small></span>
                            </label>
                            {(sessionSetLogs[exercise.name] ?? []).length > 0 && (
                              <span className="set-log-list">Series: {(sessionSetLogs[exercise.name] ?? []).map((set) => `${set.weight} kg × ${set.reps}`).join(' · ')}</span>
                            )}
                            <label>
                              Peso utilizado
                              <span className="session-weight-input"><NumInput aria-label={`Peso utilizado en ${exercise.name}`} min="0" max="999" step="0.5" value={metrics.weight} onChange={(event) => changeExerciseMetric(exercise, 'weight', Math.max(0, Number(event.target.value)))} /><small>kg</small></span>
                            </label>
                          </div>
                        )}

                        <div className="session-exercise-actions">
                          <button className="session-set-button" type="button" disabled={isComplete} onClick={() => markWorkoutSetComplete(exercise)}>
                            {isComplete ? 'Ejercicio completado' : exercise.kind === 'cardio' ? 'Marcar actividad completada' : `Completar serie ${completedSets + 1} de ${targetSets}`}
                          </button>
                        </div>
                        {exercise.kind !== 'cardio' && (() => {
                          const timer = restTimersByExercise[exercise.name] ?? createRestTimer(metrics.rest);
                          return (
                            <div className="exercise-rest-timer" aria-label={`Temporizador de descanso de ${exercise.name}`}>
                              <div className="exercise-rest-timer-copy">
                                <span className="eyebrow muted">Descanso</span>
                                <strong className={`rest-timer-display ${timer.isRunning ? 'running' : ''}`} aria-live="polite">{formatRestTime(timer.secondsLeft)}</strong>
                              </div>
                              <div className="exercise-rest-timer-actions">
                                <button className="rest-start-button" type="button" onClick={() => beginRestPeriod(exercise)}>{timer.isRunning ? 'Reiniciar descanso' : 'Iniciar descanso'}</button>
                                <button className="ghost-btn" type="button" disabled={!timer.isRunning} onClick={() => updateRestTimer(exercise.name, pauseRestTimer)}>Pausar</button>
                                <button className="ghost-btn" type="button" onClick={() => updateRestTimer(exercise.name, resetRestTimer)}>Reiniciar</button>
                              </div>
                            </div>
                          );
                        })()}
                      </article>
                    );
                  })}
                </section>

              </div>
            ) : (
              <div className="calendar-rest-state"><span className="rest-symbol">↗</span><p>No hay una rutina programada para este día.</p></div>
            )}
          </section>
        ) : activeNav === 'Progreso' ? (
          <section className="progress-screen">
            <header className="topbar">
              <div>
                <p className="eyebrow">Seguimiento personal</p>
                <h1>Progreso</h1>
              </div>
              <span className="progress-profile-name">{activeProfile?.name ?? 'Perfil local'}</span>
            </header>

            <section className="progress-panel-card" style={{ background: theme.card }}>
              <div className="section-header progress-section-header">
                <div>
                  <p className="eyebrow muted">Tendencia corporal</p>
                  <h2>Peso corporal</h2>
                </div>
                <span>{sortedBodyWeightHistory.length} registros</span>
              </div>
              <form className="progress-entry-form" onSubmit={(event) => { event.preventDefault(); recordBodyWeight(); }}>
                <label>
                  Peso actual
                  <span className="progress-input-unit">
                    <input aria-label="Peso corporal a registrar" type="number" min="1" max="500" step="0.1" value={bodyWeightFieldValue} onChange={(event) => { setProgressBodyWeightDraft(event.target.value); setProgressDraftProfileId(profileScopeId); }} />
                    <small>kg</small>
                  </span>
                </label>
                <button className="primary-btn" type="submit">Registrar peso</button>
              </form>
              <ProgressLineChart points={sortedBodyWeightHistory} unit="kg" label="Progresión del peso corporal" />
              <div className="progress-table-wrap">
                <table className="progress-history-table">
                  <thead><tr><th>Fecha</th><th>Peso corporal</th></tr></thead>
                  <tbody>
                    {sortedBodyWeightHistory.length ? sortedBodyWeightHistory.slice(-10).reverse().map((point) => (
                      <tr key={point.id}><td>{formatProgressDate(point.date)}</td><td>{point.value.toFixed(1)} kg</td></tr>
                    )) : <tr><td colSpan={2}>Registra el primer peso para empezar la gráfica.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="progress-panel-card" style={{ background: theme.card }}>
              <div className="section-header progress-section-header">
                <div>
                  <p className="eyebrow muted">Constancia</p>
                  <h2>Adherencia semanal</h2>
                </div>
                <span>Racha: {streak} {streak === 1 ? 'sesión' : 'sesiones'}</span>
              </div>
              <div className="adherence-list">
                {adherenceWeeks.map((week) => (
                  <div className="adherence-row" key={localKey(week.start)}>
                    <span>{formatProgressDate(localKey(week.start))}</span>
                    <div className="adherence-bar"><div style={{ width: `${week.planned ? Math.round((week.completed / week.planned) * 100) : 0}%` }} /></div>
                    <strong>{week.completed}/{week.planned}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="progress-panel-card" style={{ background: theme.card }}>
              <div className="section-header progress-section-header">
                <div>
                  <p className="eyebrow muted">Calendario</p>
                  <h2>Entrenamientos realizados</h2>
                </div>
                <span>{completedSessionCount} completados</span>
              </div>
              {trainingHistory.length ? (
                <div className="progress-table-wrap">
                  <table className="progress-history-table">
                    <thead><tr><th>Fecha</th><th>Sesión</th><th>Series</th><th>Volumen</th><th>Estado</th></tr></thead>
                    <tbody>{trainingHistory.map(({ date, log }) => {
                      const loggedDate = new Date(`${date}T12:00:00`);
                      const planned = getPlanForDate(loggedDate)[loggedDate.getDay()]?.exercises ?? [];
                      return (
                        <tr key={date}>
                          <td>{formatProgressDate(date)}</td>
                          <td>{log.dayName} · {log.dayType}</td>
                          <td>{sessionSets(log)}</td>
                          <td>{Math.round(sessionVolume(log))} kg</td>
                          <td>{isDayCompleted(planned, log) ? '✓ Completado' : 'Parcial'}{dayHasRecord(log) ? ' 🏆' : ''}</td>
                        </tr>
                      );
                    })}</tbody>
                  </table>
                </div>
              ) : (
                <div className="progress-empty-state">Empieza un entrenamiento desde el calendario: las cargas y series se guardarán aquí automáticamente.</div>
              )}
            </section>

            <section className="progress-panel-card" style={{ background: theme.card }}>
              <div className="section-header progress-section-header">
                <div>
                  <p className="eyebrow muted">Últimos 7 días</p>
                  <h2>Volumen por grupo muscular y 1RM estimado</h2>
                </div>
                <span>Epley: peso × (1 + reps/30)</span>
              </div>
              {groupVolume.length ? (
                <div className="progress-table-wrap">
                  <table className="progress-history-table">
                    <thead><tr><th>Grupo muscular</th><th>Series</th><th>Volumen</th></tr></thead>
                    <tbody>{groupVolume.map(([group, data]) => <tr key={group}><td>{group}</td><td>{data.sets}</td><td>{Math.round(data.volume)} kg</td></tr>)}</tbody>
                  </table>
                </div>
              ) : <div className="progress-empty-state">Completa series en una sesión para ver el volumen por grupo muscular.</div>}
              {strengthEstimates.length > 0 && (
                <div className="progress-table-wrap">
                  <table className="progress-history-table">
                    <thead><tr><th>Ejercicio</th><th>Mejor carga</th><th>1RM estimado</th></tr></thead>
                    <tbody>{strengthEstimates.slice(0, 10).map((item) => <tr key={item.name}><td>{item.name}</td><td>{item.top} kg</td><td>{item.oneRm} kg</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="progress-panel-card" style={{ background: theme.card }}>
              <div className="section-header progress-section-header">
                <div>
                  <p className="eyebrow muted">Fuerza</p>
                  <h2>Cargas por ejercicio</h2>
                </div>
                <span>{loggedExerciseNames.length} ejercicios con registros</span>
              </div>
              <div className="progress-entry-form exercise-progress-entry">
                  <label>
                    Día del plan
                    <select aria-label="Día para consultar progreso" value={progressDayIndex} onChange={(event) => { setProgressDayIndex(Number(event.target.value)); setProgressExerciseName(''); }}>
                      {editorDays.map((day) => <option key={day.index} value={day.index}>{day.name}</option>)}
                    </select>
                  </label>
                <label>
                  Ejercicio
                  <select aria-label="Ejercicio para registrar carga" value={selectedProgressExerciseName} onChange={(event) => setProgressExerciseName(event.target.value)} disabled={progressExerciseOptions.length === 0}>
                      {progressExerciseOptions.length === 0 ? <option value="">No hay ejercicios de fuerza este día</option> : progressExerciseOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
                {selectedProgressExercise && selectedProgressMetrics && (
                  <label>
                    Carga utilizada
                    <span className="progress-input-unit">
                      <NumInput aria-label={`Carga actual de ${selectedProgressExercise.name}`} min="0" max="999" step="0.5" value={selectedProgressMetrics.weight} onChange={(event) => changeExerciseMetric(selectedProgressExercise, 'weight', Math.max(0, Number(event.target.value)))} />
                      <small>kg</small>
                    </span>
                  </label>
                )}
                <button className="primary-btn" type="button" disabled={!selectedProgressExercise} onClick={recordExerciseLoad}>Registrar carga</button>
              </div>

              {loggedExerciseNames.length ? (
                <div className="exercise-progress-list">
                  {loggedExerciseNames.map((exerciseName) => {
                    const points = [...(progressHistory.exerciseLoads[exerciseLoadKey(progressDayIndex, exerciseName)] ?? progressHistory.exerciseLoads[exerciseName] ?? [])]
                      .sort((first, second) => first.date.localeCompare(second.date));
                    return (
                      <article className="exercise-progress-card" key={exerciseName}>
                        <div className="exercise-progress-title">
                          <h3>{exerciseName} · {progressDay?.name ?? weekdayNames[progressDayIndex]}</h3>
                          <span>{points.length} registros</span>
                        </div>
                        <ProgressLineChart points={points} unit="kg" label={`Progresión de carga para ${exerciseName}`} records={recordIds(points)} />
                        {bestOneRepMax(workoutLog, exerciseName) > 0 && <p className="one-rm-note">1RM estimado: <strong>{bestOneRepMax(workoutLog, exerciseName)} kg</strong> (fórmula de Epley con tus series registradas)</p>}
                        <div className="progress-table-wrap">
                          <table className="progress-history-table">
                            <thead><tr><th>Fecha</th><th>Carga utilizada</th></tr></thead>
                            <tbody>{points.slice(-10).reverse().map((point) => (
                              <tr key={point.id}><td>{formatProgressDate(point.date)}</td><td>{point.value.toFixed(1)} kg</td></tr>
                            ))}</tbody>
                          </table>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="progress-empty-state">Aún no hay cargas registradas. Selecciona un ejercicio y guarda la carga usada para iniciar su historial.</div>
              )}
            </section>
          </section>
        ) : activeNav === 'Nutrición' ? (
          <NutritionModule
            scopeId={profileScopeId}
            profile={{
              name: activeProfile?.name ?? '',
              sex: activeProfile?.sex ?? '',
              age: activeProfile && Number(activeProfile.age) > 0 ? Number(activeProfile.age) : null,
              weightKg: activeProfile && Number(activeProfile.weight) > 0 ? Number(activeProfile.weight) : null,
              heightCm: activeProfile && Number(activeProfile.height) > 0 ? Number(activeProfile.height) : null,
              goalText: activeProfile?.goal ?? '',
              activityLevel: activeProfile?.activityLevel ?? '',
              experience: activeProfile?.experience ?? '',
            }}
            entriesByDay={nutritionData.entriesByDay}
            waterGoalMl={nutritionData.waterGoalMl}
            proteinGoalGrams={nutritionData.proteinGoalGrams}
            onAddEntries={addNutritionEntries}
            onRemoveEntry={removeNutritionEntry}
            onProteinGoal={(grams) => updateNutritionGoal('proteinGoalGrams', grams)}
            plan={getPlanForDate(todayDate)}
            metrics={exerciseMetrics}
            bodyWeight={progressHistory.bodyWeight}
            exerciseLoads={progressHistory.exerciseLoads}
            trainedDates={Object.entries(workoutLog).filter(([date, log]) => {
              const loggedDate = new Date(`${date}T12:00:00`);
              return isDayCompleted(getPlanForDate(loggedDate)[loggedDate.getDay()]?.exercises ?? [], log);
            }).map(([date]) => date)}
            onWaterGoal={(ml) => updateNutritionGoal('waterGoalMl', ml)}
          />
        ) : activeNav === 'Logros' ? (
          <GamificationModule
            report={gamReport}
            state={gamState}
            today={gamToday}
            ranking={gamRanking}
            exerciseNames={[...new Set([...Object.values(activeTrainingPlan), ...Object.values(weeklyRotation.weekB)].flatMap((day) => day?.exercises.map((exercise) => exercise.name) ?? []))]}
            onState={updateGam}
          />
        ) : activeNav === 'Usuarios' ? (
          <section className="users-screen">
            <header className="topbar">
              <div>
                <p className="eyebrow">Perfiles personales</p>
                <h1>Usuarios</h1>
              </div>
              <button className="primary-btn" type="button" onClick={startNewProfile}>Nuevo perfil</button>
            </header>

            <div className="user-layout">
              <section className="user-list-panel" style={{ background: theme.card }}>
                <div className="section-header">
                  <h2>Perfiles</h2>
                  <span>{profiles.length}</span>
                </div>
                {profiles.length > 0 ? (
                  <div className="profile-list">
                    {profiles.map((profile) => (
                      <button
                        aria-pressed={activeProfile?.id === profile.id}
                        className={`profile-option ${activeProfile?.id === profile.id ? 'active' : ''}`}
                        key={profile.id}
                        onClick={() => selectProfile(profile.id)}
                        type="button"
                      >
                        <span className="profile-avatar">{profile.name.trim().charAt(0).toUpperCase()}</span>
                        <span className="profile-option-details">
                          <strong>{profile.name}</strong>
                          <small>{[profile.age && `${profile.age} años`, profile.weight && `${profile.weight} kg`].filter(Boolean).join(' · ') || 'Datos por completar'}</small>
                        </span>
                        <span className="profile-option-state">{activeProfile?.id === profile.id ? 'Activo' : 'Elegir'}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="profile-empty-state">Aún no hay perfiles.</p>
                )}
                <CloudPanel />
                <PrivacySettings state={gamState} onState={updateGam} />
              </section>

              <form className="profile-editor" onSubmit={saveProfile} style={{ background: theme.card }}>
                <div className="section-header profile-editor-header">
                  <div>
                    <p className="eyebrow muted">{editingProfileId ? 'Usuario seleccionado' : 'Nuevo usuario'}</p>
                    <h2>{editingProfileId ? profileDraft.name || 'Editar perfil' : 'Crear perfil'}</h2>
                  </div>
                  {editingProfileId && <span className="profile-status">Activo</span>}
                </div>

                <section className="profile-form-section">
                  <h3>Datos personales</h3>
                  <div className="profile-fields">
                    <label className="profile-field profile-field-wide">
                      <span>Nombre</span>
                      <input autoComplete="name" maxLength={60} required value={profileDraft.name} onChange={(event) => updateProfileField('name', event.target.value)} />
                    </label>
                    <label className="profile-field">
                      <span>Edad</span>
                      <div className="profile-input-unit"><input min="13" max="110" type="number" value={profileDraft.age} onChange={(event) => updateProfileField('age', event.target.value)} /><small>años</small></div>
                    </label>
                    <label className="profile-field">
                      <span>Sexo</span>
                      <select value={profileDraft.sex} onChange={(event) => updateProfileField('sex', event.target.value)}>
                        <option value="">Seleccionar</option>
                        <option>Mujer</option>
                        <option>Hombre</option>
                      </select>
                    </label>
                    <label className="profile-field">
                      <span>Peso actual</span>
                      <div className="profile-input-unit"><input min="0" max="500" step="0.1" type="number" value={profileDraft.weight} onChange={(event) => updateProfileField('weight', event.target.value)} /><small>kg</small></div>
                    </label>
                    <label className="profile-field">
                      <span>Altura</span>
                      <div className="profile-input-unit"><input min="0" max="250" step="0.1" type="number" value={profileDraft.height} onChange={(event) => updateProfileField('height', event.target.value)} /><small>cm</small></div>
                    </label>
                  </div>
                </section>

                <section className="profile-form-section">
                  <h3>Objetivo y entrenamiento</h3>
                  <div className="profile-fields">
                    <label className="profile-field">
                      <span>Objetivo</span>
                      <select value={profileDraft.goal} onChange={(event) => updateProfileField('goal', event.target.value)}>
                        <option value="">Seleccionar</option>
                        <option>Pérdida de grasa</option>
                        <option>Ganancia muscular</option>
                        <option>Fuerza</option>
                        <option>Resistencia</option>
                        <option>Mantenimiento</option>
                        <option>Salud general</option>
                      </select>
                    </label>
                    <label className="profile-field">
                      <span>Peso objetivo</span>
                      <div className="profile-input-unit"><input min="0" max="500" step="0.1" type="number" value={profileDraft.goalWeight} onChange={(event) => updateProfileField('goalWeight', event.target.value)} /><small>kg</small></div>
                    </label>
                    <label className="profile-field">
                      <span>Nivel de actividad</span>
                      <select value={profileDraft.activityLevel} onChange={(event) => updateProfileField('activityLevel', event.target.value)}>
                        <option value="">Seleccionar</option>
                        <option>Sedentario</option>
                        <option>Ligero · 1-2 días/semana</option>
                        <option>Moderado · 3-4 días/semana</option>
                        <option>Alto · 5-6 días/semana</option>
                        <option>Muy alto · actividad diaria</option>
                      </select>
                    </label>
                    <label className="profile-field">
                      <span>Experiencia</span>
                      <select value={profileDraft.experience} onChange={(event) => updateProfileField('experience', event.target.value)}>
                        <option value="">Seleccionar</option>
                        <option>Principiante</option>
                        <option>Intermedio</option>
                        <option>Avanzado</option>
                      </select>
                    </label>
                    <label className="profile-field">
                      <span>Entrenamientos por semana</span>
                      <div className="profile-input-unit"><input min="1" max="7" type="number" value={profileDraft.trainingDays} onChange={(event) => updateProfileField('trainingDays', event.target.value)} /><small>días</small></div>
                    </label>
                    <label className="profile-field profile-field-wide">
                      <span>Lesiones o limitaciones</span>
                      <textarea maxLength={500} rows={3} value={profileDraft.limitations} onChange={(event) => updateProfileField('limitations', event.target.value)} />
                    </label>
                  </div>
                </section>

                <div className="profile-actions">
                  {editingProfileId && <button className="danger-btn" onClick={deleteProfile} type="button">Eliminar perfil</button>}
                  <button className="primary-btn" type="submit">Guardar perfil</button>
                </div>
              </form>
            </div>
          </section>
        ) : activeNav === 'Ejercicios' ? (
          <section className="exercise-editor-screen">
            <header className="topbar">
              <div>
                <p className="eyebrow">Plan por perfil</p>
                <h1>Editor de ejercicios</h1>
              </div>
              <button className="ghost-btn" type="button" onClick={() => setActiveNav('Calendario')}>Ver calendario</button>
            </header>

            <div className="exercise-editor-toolbar" style={{ background: theme.card }}>
              {hasAlternatingDays && (
                <label className="editor-day-field rotation-start-field">
                  <span>Inicio de Semana A</span>
                  <input aria-label="Fecha de inicio de Semana A" type="date" value={weeklyRotation.anchorWeekStart} onChange={(event) => changeRotationStart(event.target.value)} />
                </label>
              )}
              <label className="editor-day-field">
                <span>Día del plan</span>
                <select aria-label="Día del plan a editar" value={editorDayIndex} onChange={(event) => { setEditorDayIndex(Number(event.target.value)); setEditorPlanWeek('A'); }}>
                  {editorDays.map((day) => <option key={day.index} value={day.index}>{day.name}</option>)}
                </select>
              </label>
              <label className="editor-day-field">
                <span>Tipo de rutina para este día</span>
                <select aria-label="Tipo de rutina para este día" value={editorDayRotationMode} onChange={(event) => changeDayRotationMode(editorDayIndex, event.target.value as WeeklyRotation['mode'])}>
                  <option value="fixed">Fija · se repite cada semana</option>
                  <option value="alternating">Alterna · semanas A y B</option>
                </select>
              </label>
              <label className="editor-day-field">
                <span>Tipo de día</span>
                <select aria-label="Tipo de día del plan" value={editorDay?.type ?? 'Personalizado'} onChange={(event) => changeDayType(event.target.value)}>
                  {dayTypeOptions.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <div className="routine-clipboard-controls">
                <div className="routine-clipboard-buttons">
                  <button className="ghost-btn" type="button" disabled={!editorDay} onClick={copyRoutineToClipboard}>Copiar rutina</button>
                  <button className="ghost-btn" type="button" disabled={!routineClipboard} onClick={pasteRoutineFromClipboard}>Pegar rutina</button>
                </div>
                <span className="routine-clipboard-status" aria-live="polite">
                  {routineClipboard
                    ? `Portapapeles: ${weekdayNames[routineClipboard.sourceDayIndex]}${routineClipboard.sourceWeek ? ` · Semana ${routineClipboard.sourceWeek}` : ''}`
                    : 'Portapapeles vacío'}
                </span>
              </div>
              <p>Los cambios se guardan para {activeProfile?.name ?? 'este dispositivo'} y se reflejan en el calendario.</p>
            </div>

            {editorDayRotationMode === 'alternating' && (
              <div className="weekly-plan-switch">
                <div className="weekly-plan-tabs" role="group" aria-label="Semana del plan a editar">
                  <button className={editorPlanWeek === 'A' ? 'selected' : ''} type="button" aria-pressed={editorPlanWeek === 'A'} onClick={() => setEditorPlanWeek('A')}>Semana A</button>
                  <button className={editorPlanWeek === 'B' ? 'selected' : ''} type="button" aria-pressed={editorPlanWeek === 'B'} onClick={() => setEditorPlanWeek('B')}>Semana B</button>
                </div>
                <p>Este día alterna entre las semanas A y B. Los demás días mantienen su propia configuración.</p>
              </div>
            )}

            <div className="exercise-editor-grid">
              <section className="editor-plan-panel" style={{ background: theme.card }}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow muted">{editorDay?.type ?? 'Día libre'}</p>
                    <h2>{editorDays.find((day) => day.index === editorDayIndex)?.name}</h2>
                  </div>
                  <span>{editorDay?.exercises.length ?? 0} ejercicios</span>
                </div>
                {editorDay?.exercises.length ? (
                  <div className="editor-plan-list">
                    {editorDay.exercises.map((exercise) => {
                      const metrics = getMetrics(exerciseMetrics, exercise);
                      return (
                        <article className="editor-plan-exercise" key={exercise.name}>
                          <div className="editor-plan-exercise-title">
                            <div>
                              <span className="exercise-group">{exercise.group}</span>
                              <strong>{exercise.name}</strong>
                              <small>{exercise.equipment ?? 'Equipo por definir'}</small>
                            </div>
                            <button className="editor-remove-button" type="button" aria-label={`Quitar ${exercise.name} del plan`} onClick={() => removePlanExercise(exercise.name)}>×</button>
                          </div>
                          {exercise.kind === 'cardio' ? (
                            <div className="editor-plan-metrics cardio-plan-metrics">
                              <label>Nivel 1-10<NumInput aria-label={`Nivel de cardio de ${exercise.name}`} min="1" max="10" value={metrics.level} onChange={(event) => changeExerciseMetric(exercise, 'level', Math.min(10, Math.max(1, Number(event.target.value))))} /></label>
                              <label>Tiempo min<NumInput aria-label={`Tiempo de cardio de ${exercise.name}`} min="1" max="300" value={metrics.duration} onChange={(event) => changeExerciseMetric(exercise, 'duration', Math.max(1, Number(event.target.value)))} /></label>
                            </div>
                          ) : (
                            <div className="editor-plan-metrics">
                              <label>Series<NumInput aria-label={`Series de ${exercise.name}`} min="1" max="20" value={metrics.sets} onChange={(event) => changeExerciseMetric(exercise, 'sets', Math.max(1, Number(event.target.value)))} /></label>
                              <label>Reps<NumInput aria-label={`Repeticiones de ${exercise.name}`} min="1" max="100" value={metrics.reps} onChange={(event) => changeExerciseMetric(exercise, 'reps', Math.max(1, Number(event.target.value)))} /></label>
                              <label>Peso kg<NumInput aria-label={`Peso de ${exercise.name}`} min="0" max="999" step="0.5" value={metrics.weight} onChange={(event) => changeExerciseMetric(exercise, 'weight', Math.max(0, Number(event.target.value)))} /></label>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="editor-empty-state">Este día está libre. Añade ejercicios desde el repertorio.</p>
                )}
              </section>

              <section className="exercise-library-panel" style={{ background: theme.card }}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow muted">{profileExerciseLibrary.length} ejercicios</p>
                    <h2>Repertorio</h2>
                  </div>
                </div>

                <div className="custom-exercise-creation">
                  <button
                    className="primary-btn custom-exercise-toggle"
                    type="button"
                    aria-expanded={isCustomExerciseFormOpen}
                    onClick={() => { setIsCustomExerciseFormOpen((open) => !open); setCustomExerciseMessage(''); }}
                  >
                    {isCustomExerciseFormOpen ? 'Cerrar formulario' : 'Agregar nuevo ejercicio'}
                  </button>
                  {isCustomExerciseFormOpen && (
                    <form className="custom-exercise-form" onSubmit={createCustomExercise}>
                      <label>
                        Nombre del ejercicio
                        <input autoFocus maxLength={80} required value={newExerciseName} onChange={(event) => setNewExerciseName(event.target.value)} placeholder="Ej. Press unilateral en polea" />
                      </label>
                      <label>
                        Grupo muscular
                        <select value={newExerciseGroup} onChange={(event) => setNewExerciseGroup(event.target.value as MuscleGroup)}>
                          {muscleGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                        </select>
                      </label>
                      <label>
                        Equipo utilizado
                        <select value={newExerciseEquipment} onChange={(event) => setNewExerciseEquipment(event.target.value as EquipmentType)}>
                          {equipmentTypes.map((equipment) => <option key={equipment} value={equipment}>{equipment}</option>)}
                        </select>
                      </label>
                      <div className="custom-exercise-preview">
                        <MuscleDiagram exercise={{ name: newExerciseName.trim() || 'Nuevo ejercicio', group: newExerciseGroup }} size="sm" />
                        <span>Ilustración para <strong>{newExerciseGroup}</strong></span>
                      </div>
                      <button className="primary-btn" type="submit">Guardar ejercicio</button>
                      {customExerciseMessage && <p className="custom-exercise-message" role="status">{customExerciseMessage}</p>}
                    </form>
                  )}
                </div>

                {(() => {
                  const recommended = recommendedExercisesFor(editorDay?.type ?? '', 10)
                    .filter((exercise) => !editorDay?.exercises.some((item) => item.name === exercise.name));
                  if (recommended.length === 0) return null;
                  return (
                    <section className="library-recommended">
                      <p className="eyebrow muted">Recomendados para {editorDay?.type}</p>
                      <div className="library-recommended-list">
                        {recommended.map((exercise) => (
                          <article className="library-exercise-row" key={exercise.name}>
                            <div className="library-exercise-info">
                              <MuscleDiagram exercise={exercise} size="sm" />
                              <span className="library-exercise-copy">
                                <strong>{exercise.name}</strong>
                                <small>{exercise.group} · {exercise.equipment}</small>
                              </span>
                            </div>
                            <button className="editor-add-button" type="button" onClick={() => addLibraryExercise(exercise)}>Añadir</button>
                          </article>
                        ))}
                      </div>
                    </section>
                  );
                })()}

                <div className="library-filters">
                  <input aria-label="Buscar ejercicio" type="search" placeholder="Buscar ejercicio" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} />
                  <select aria-label="Filtrar por grupo o actividad" value={muscleFilter} onChange={(event) => setMuscleFilter(event.target.value as MuscleGroup | 'Todos')}>
                    <option value="Todos">Todos los grupos</option>
                    {muscleGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                  </select>
                  <select aria-label="Filtrar por equipo" value={equipmentFilter} onChange={(event) => setEquipmentFilter(event.target.value as EquipmentType | 'Todos')}>
                    <option value="Todos">Todo el equipo</option>
                    {equipmentTypes.map((equipment) => <option key={equipment} value={equipment}>{equipment}</option>)}
                  </select>
                </div>
                <div className="library-groups">
                  {groupedLibrary.length ? groupedLibrary.map(({ group, exercises }) => (
                    <section className="library-muscle-block" key={group}>
                      <div className="library-muscle-heading"><h3>{group}</h3><span>{exercises.length}</span></div>
                      {exercises.map((exercise) => {
                        const alreadyAdded = Boolean(editorDay?.exercises.some((item) => item.name === exercise.name));
                        return (
                          <article className="library-exercise-row" key={exercise.name}>
                            <div className="library-exercise-info">
                              <MuscleDiagram exercise={exercise} size="sm" />
                              <span className="library-exercise-copy">
                                <strong>{exercise.name}</strong>
                                <small>{exercise.equipment}{customExercises.some((custom) => custom.name === exercise.name) ? ' · Personalizado' : ''}</small>
                              </span>
                            </div>
                            <button className="editor-add-button" type="button" disabled={alreadyAdded} onClick={() => addLibraryExercise(exercise)}>
                              {alreadyAdded ? 'Añadido' : 'Añadir'}
                            </button>
                          </article>
                        );
                      })}
                    </section>
                  )) : <p className="editor-empty-state">No hay ejercicios que coincidan con esos filtros.</p>}
                </div>
              </section>
            </div>
          </section>
        ) : activeNav === 'Calendario' ? (
          <section className="calendar-screen">
            <header className="topbar calendar-topbar">
              <div>
                <p className="eyebrow">Tu planificación</p>
                <h1>Calendario</h1>
              </div>
              <div className="calendar-view-switch" role="group" aria-label="Vista del calendario">
                <button className={calendarView === 'week' ? 'selected' : ''} type="button" onClick={() => setCalendarView('week')}>Semana</button>
                <button className={calendarView === 'month' ? 'selected' : ''} type="button" onClick={() => setCalendarView('month')}>Mes</button>
              </div>
            </header>

            <div className="calendar-toolbar">
              <button className="calendar-arrow" type="button" aria-label="Periodo anterior" onClick={() => changeCalendarDate(-1)}>‹</button>
              <h2>{calendarView === 'week' ? formatDateRange(weekStart, addDays(weekStart, 6)) : formatMonth(calendarDate)}</h2>
              <button className="calendar-arrow" type="button" aria-label="Periodo siguiente" onClick={() => changeCalendarDate(1)}>›</button>
              <button className="today-button" type="button" onClick={() => openCalendarDate(new Date())}>Hoy</button>
            </div>

            {calendarView === 'week' ? (
              <div className="week-grid">
                {visibleWeek.map((date, index) => {
                  const day = getPlanForDate(date)[date.getDay()];
                  const selected = dateKey(date) === dateKey(selectedDate);
                  const status = dayStatus(date);
                  return (
                    <button key={dateKey(date)} className={`week-day ${selected ? 'selected' : ''} ${day ? 'has-workout' : ''} ${status === 'done' ? 'day-done' : status === 'partial' ? 'day-partial' : ''}`} type="button" onClick={() => openCalendarDate(date)}>
                      <span className="week-day-name">{weekDays[index]}</span>
                      <strong>{date.getDate()}</strong>
                      {status !== 'none' && <span className="day-check">{status === 'done' ? '✓ Completado' : 'En progreso'}{dayHasRecord(workoutLog[localDateKey(date)]) ? ' 🏆' : ''}</span>}
                      {day ? <><span className="day-type">{day.type}</span><span className="day-exercise-preview">{day.exercises.slice(0, 3).map((exercise) => exercise.name).join(' · ')}{day.exercises.length > 3 ? ` +${day.exercises.length - 3}` : ''}</span></> : <span className="rest-label">Descanso</span>}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="month-calendar">
                {weekDays.map((day) => <div className="month-weekday" key={day}>{day}</div>)}
                {visibleMonth.map((date) => {
                  const day = getPlanForDate(date)[date.getDay()];
                  const selected = dateKey(date) === dateKey(selectedDate);
                  const inMonth = date.getMonth() === calendarDate.getMonth();
                  const status = dayStatus(date);
                  return (
                    <button key={dateKey(date)} className={`month-day ${selected ? 'selected' : ''} ${!inMonth ? 'outside-month' : ''} ${day ? 'has-workout' : ''} ${status === 'done' ? 'day-done' : status === 'partial' ? 'day-partial' : ''}`} type="button" onClick={() => openCalendarDate(date)}>
                      <span className="month-day-number">{date.getDate()}{status === 'done' && <b className="month-check" aria-label="Completado"> ✓</b>}{dayHasRecord(workoutLog[localDateKey(date)]) && <b className="month-trophy" aria-label="Récord personal"> 🏆</b>}</span>
                      {day && <span className="month-workout-label">{day.type}</span>}
                      {day?.exercises.length ? (
                        <span className="month-exercise-preview">
                          {day.exercises.slice(0, 2).map((exercise) => exercise.name).join(' · ')}
                          {day.exercises.length > 2 ? ` +${day.exercises.length - 2}` : ''}
                        </span>
                      ) : null}
                      {!day && inMonth && <span className="month-rest-label">Descanso</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <section className="selected-day-section">
              <div className="section-header">
                <div>
                  <p className="eyebrow muted">{new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(selectedDate)}</p>
                  <h2>{selectedDay ? `${selectedDay.name} · ${selectedDay.type}` : 'Día de descanso'}</h2>
                </div>
                <span>{selectedDay ? `${selectedDay.exercises.length} ejercicios` : 'Recuperación'}</span>
              </div>
              {dayHasRecord(selectedDayLog) && <div className="pr-banner">🏆 Este día batiste un récord personal.</div>}
              {recoveryAlerts.length > 0 && <div className="recovery-alert" role="alert">{recoveryAlerts.map((message) => <p key={message}>⚠️ {message}</p>)}</div>}
              {selectedDay && (
                <div className={`calendar-day-action ${selectedDayCompleted ? 'done' : ''}`}>
                  <span>{selectedDayCompleted ? '✓ Entrenamiento completado' : `Progreso: ${completedDailyExercises}/${dailyExercises.length} ejercicios`}</span>
                  <button className="primary-btn" type="button" disabled={!dailyExercises.length} onClick={startWorkout}>
                    {selectedDayCompleted ? 'Repetir entrenamiento' : isDayStarted(selectedDayLog) ? 'Continuar entrenamiento' : 'Empezar entrenamiento'}
                  </button>
                </div>
              )}
              {selectedDay ? (
                <div className="calendar-exercise-list">{selectedDay.exercises.map(renderCalendarExercise)}</div>
              ) : (
                <div className="calendar-rest-state"><span className="rest-symbol">↗</span><p>Un día para recuperar y volver con energía.</p></div>
              )}
            </section>
          </section>
        ) : screen === 'overview' ? (
          <>
            <header className="topbar">
              <div>
                <p className="eyebrow">{activeProfile?.name ?? 'Invitado'}</p>
                <h1>{currentTitle}</h1>
              </div>
              <button className="primary-btn" type="button" disabled={!selectedDay?.exercises.length} onClick={startWorkout}>
                Empezar entrenamiento
              </button>
            </header>

            <section
              className="hero-card"
              style={{ background: `linear-gradient(135deg, ${theme.accent}, #ff9d3d)` }}
            >
              <div>
                <p className="eyebrow hero-eyebrow">Próximo entrenamiento</p>
                {nextWorkout ? (
                  <>
                    <h2>{nextWorkout.day.name} · {nextWorkout.day.type}</h2>
                    {nextWorkout.offset === 0 && nextWorkoutProgress > 0 && <p>Llevas {nextWorkoutProgress}/{nextWorkout.day.exercises.length} ejercicios hoy</p>}
                    <p>{nextWorkoutDateLabel} · {nextWorkout.day.exercises.map((exercise) => exercise.name).slice(0, 3).join(' · ')}{nextWorkout.day.exercises.length > 3 ? ` +${nextWorkout.day.exercises.length - 3}` : ''}</p>
                  </>
                ) : (
                  <>
                    <h2>{todayDone ? 'Entrenamiento de hoy completado ✓' : 'Sin sesiones programadas'}</h2>
                    <p>Configura tu plan semanal en el editor de ejercicios.</p>
                  </>
                )}
              </div>
              <div className="hero-actions">
                {nextWorkoutIsToday && <button className="hero-link" type="button" onClick={startWorkout}>{nextWorkoutProgress > 0 ? 'Continuar' : 'Empezar ahora'}</button>}
                <button className="hero-link" type="button" onClick={() => setActiveNav('Calendario')}>Ver plan</button>
              </div>
            </section>

            {recoveryAlerts.length > 0 && <div className="recovery-alert" role="alert">{recoveryAlerts.map((message) => <p key={message}>⚠️ {message}</p>)}</div>}
            <section className="stats-grid adherence-grid" aria-label="Constancia semanal">
              <div className="stat-card summary-stat-card" style={{ background: theme.card }}>
                <span>Esta semana</span>
                <strong>{thisWeekAdherence.completed}/{thisWeekAdherence.planned}<small>entrenos</small></strong>
              </div>
              <div className="stat-card summary-stat-card" style={{ background: theme.card }}>
                <span>Racha actual</span>
                <strong>{streak}<small>{streak === 1 ? 'sesión' : 'sesiones'}</small></strong>
              </div>
              <div className="stat-card summary-stat-card" style={{ background: theme.card }}>
                <span>Récords personales</span>
                <strong>{recordCount}<small>🏆</small></strong>
              </div>
            </section>

            <section className="stats-grid daily-summary-grid" aria-label="Resumen del día">
              {dailySummaryStats.map((stat) => (
                <div key={stat.label} className="stat-card summary-stat-card" style={{ background: theme.card }}>
                  <span>{stat.label}</span>
                  <strong>{stat.value}</strong>
                </div>
              ))}
            </section>

            {stats.length > 0 && (
              <section className="stats-grid">
                {stats.map((stat) => (
                  <div key={stat.label} className="stat-card" style={{ background: theme.card }}>
                    <span>{stat.label}</span>
                    <strong>
                      {stat.value}
                      <small>{stat.unit}</small>
                    </strong>
                  </div>
                ))}
              </section>
            )}

            <section className="content-grid">
              <HomeRanking report={gamReport} state={gamState} name={activeProfile?.name ?? 'Perfil local'} onOpen={() => setActiveNav('Logros')} />

              <div className="card side-card home-nutrition-card" style={{ background: theme.card }}>
                <div className="section-header">
                  <div>
                    <p className="eyebrow muted">Objetivos diarios</p>
                    <h3>Nutrición hoy</h3>
                  </div>
                  <button className="daily-plan-link" type="button" onClick={() => setActiveNav('Nutrición')}>Ver registro</button>
                </div>

                <div className="home-nutrition-goals">
                  <div className="home-nutrition-goal">
                    <div className="home-nutrition-goal-label"><span>Proteína</span><strong>{proteinToday} / {nutritionData.proteinGoalGrams} g</strong></div>
                    <div className="nutrition-progress-track" role="progressbar" aria-label="Progreso del objetivo de proteína" aria-valuemin={0} aria-valuemax={nutritionData.proteinGoalGrams} aria-valuenow={Math.min(proteinToday, nutritionData.proteinGoalGrams)}>
                      <span className="protein-progress-fill" style={{ width: `${Math.min(100, (proteinToday / nutritionData.proteinGoalGrams) * 100)}%` }} />
                    </div>
                  </div>
                  <div className="home-nutrition-goal">
                    <div className="home-nutrition-goal-label"><span>Agua</span><strong>{(waterToday / 1000).toFixed(1)} / {(nutritionData.waterGoalMl / 1000).toFixed(1)} L</strong></div>
                    <div className="nutrition-progress-track" role="progressbar" aria-label="Progreso del objetivo de agua" aria-valuemin={0} aria-valuemax={nutritionData.waterGoalMl} aria-valuenow={Math.min(waterToday, nutritionData.waterGoalMl)}>
                      <span className="water-progress-fill" style={{ width: `${Math.min(100, (waterToday / nutritionData.waterGoalMl) * 100)}%` }} />
                    </div>
                  </div>
                </div>

                <div className="home-nutrition-macros">
                  <div><span>Kcal aprox.</span><strong>{caloriesToday}<small> kcal</small></strong></div>
                  <div><span>Carbohidratos</span><strong>{carbohydratesToday.toFixed(0)}<small> g</small></strong></div>
                  <div><span>Grasas</span><strong>{fatToday.toFixed(0)}<small> g</small></strong></div>
                </div>

                {mealEntriesToday.length === 0 && (
                  <p className="home-nutrition-empty">Registra comidas para ver los macros estimados.</p>
                )}
                {nutritionEntriesToday.length > 0 && (
                  <span className="home-nutrition-entry-count">{nutritionEntriesToday.length} registros hoy</span>
                )}
              </div>
            </section>
          </>
        ) : (
          <section className="detail-screen">
            <header className="detail-header">
              <button className="back-btn" type="button" onClick={() => setScreen('overview')}>
                ← Back
              </button>
              <span className="tag">Exercise detail</span>
            </header>

            <div className="detail-card" style={{ background: theme.card }}>
              <div className="detail-top">
                <div>
                  <p className="eyebrow muted">Main lift</p>
                  <h2>{selectedExercise.name}</h2>
                </div>
                <span className={`status-pill ${completed[selectedExercise.name] ? 'done' : ''}`}>
                  {completed[selectedExercise.name] ? 'Completed' : 'Pending'}
                </span>
              </div>

              <div className="detail-grid">
                <div className="metric-box">
                  <span>Sets</span>
                  <strong>{selectedExercise.sets}</strong>
                </div>
                <div className="metric-box">
                  <span>Reps</span>
                  <strong>{selectedExercise.reps}</strong>
                </div>
                <div className="metric-box">
                  <span>Tempo</span>
                  <strong>3-1-1</strong>
                </div>
                <div className="metric-box">
                  <span>Rest</span>
                  <strong>60s</strong>
                </div>
              </div>

              <div className="detail-copy">
                <p>
                  Focus on full range of motion and controlled lowering. Keep the shoulders stable and
                  drive with your chest and triceps.
                </p>
              </div>

              <div className="detail-actions">
                <button className="primary-btn large" type="button" onClick={toggleExercise}>
                  {completed[selectedExercise.name] ? 'Mark as not done' : 'Mark as done'}
                </button>
                <button className="ghost-btn" type="button">
                  Notes
                </button>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
