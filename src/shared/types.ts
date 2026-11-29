export type UserRole = 'student' | 'teacher' | 'parent' | 'admin';

export type AppSection =
  | 'student-home'
  | 'agenda'
  | 'classes'
  | 'assignments'
  | 'homework'
  | 'mira'
  | 'learning-journey'
  | 'flaws-or-errors'
  | 'fixes-or-corrections'
  | 'scenarios'
  | 'growth-journey'
  | 'bestie-accountability'
  | 'virtual-academy'
  | 'digital-bedroom'
  | 'my-world'
  | 'world-builder'
  | 'arcade'
  | 'friends'
  | 'achievements'
  | 'notifications'
  | 'messages'
  | 'teacher-portal'
  | 'parent-portal'
  | 'admin-portal'
  | 'settings';

export type GraphicsQuality = 'high' | 'balanced' | 'performance';
export type TextScale = 'sm' | 'md' | 'lg' | 'xl';

export interface AccessibilityPrefs {
  textScale: TextScale;
  darkMode: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  graphicsQuality: GraphicsQuality;
  captionsEnabled: boolean;
  ttsEnabled: boolean;
  prefer2DWorlds: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  schoolId: string;
  schoolName: string;
  realSchoolName?: string;
  orgId: string;
  grade?: string;
  ageGroup?: string;
  weeklyCredits?: number;
  accessibilityPrefs?: AccessibilityPrefs;
}

export interface VisionProfile {
  studentId: string;
  realSchoolName: string;
  visionStatement: string;
  targetGoals: string[];
  updatedAt: string;
}

export interface LoopBreakerEntry {
  id: string;
  studentId: string;
  loopPattern: string;
  triggerNote: string;
  steeredAwayFrom: string;
  visionAction: string;
  status: 'ACTIVE_LOOP' | 'LOOP_BROKEN';
  createdAt: string;
  brokenAt?: string | null;
}

export interface AvatarConfig {
  studentId: string;
  skinTone: string;
  hairStyle: 'short' | 'curly' | 'braids' | 'bob' | 'bun';
  hairColor: string;
  outfitStyle: 'hoodie' | 'jacket' | 'sweater' | 'sport' | 'artist';
  outfitColor: string;
  accessory: 'none' | 'glasses' | 'headphones' | 'cap' | 'backpack';
  miraName: string;
  miraStyle: 'warm-mentor' | 'curious-explorer' | 'calm-coach' | 'creative-guide';
  miraOutfit: 'sage-blazer' | 'cobalt-cardigan' | 'amber-vest' | 'slate-tunic';
  miraHair: 'wavy-bob' | 'high-bun' | 'short-crop' | 'braided';
  miraAccessory: 'lapel-pin' | 'reading-glasses' | 'notebook' | 'star-badge';
  miraVoice: 'clear-warm' | 'bright-steady' | 'calm-gentle';
  miraTone: 'encouraging' | 'step-by-step' | 'playful-curious' | 'concise';
  miraInterests: string[];
}

export interface TimetableEntry {
  id: string;
  studentId: string;
  schoolId: string;
  scheduleType: 'weekday' | 'ab_day' | 'rotating' | 'block' | 'alternating_week';
  dayKey: string;
  periodNum: number;
  startTime: string;
  endTime: string;
  classroomId?: string | null;
  title: string;
  subjectTag?: string;
  academyLocation: string;
  teacherName?: string;
  isBreak: boolean;
  isExtracurricular: boolean;
}

export interface ScheduleException {
  id: string;
  schoolId: string;
  targetStudentId?: string | null;
  targetClassroomId?: string | null;
  exceptionDate: string;
  exceptionType: 'substitute' | 'assembly' | 'field_trip' | 'early_dismissal' | 'room_change' | 'cancel';
  title: string;
  notes: string;
  newLocation?: string | null;
  substituteTeacher?: string | null;
  createdBy: string;
}

export interface Classroom {
  id: string;
  schoolId: string;
  teacherId: string;
  teacherName: string;
  name: string;
  subject: string;
  roomCode: string;
  academyZone: string;
  description: string;
  materials: { id: string; title: string; type: 'worksheet' | 'reading' | 'study_guide' | 'handout'; content: string }[];
  studentCount?: number;
}

export interface Assignment {
  id: string;
  classroomId: string;
  classroomName?: string;
  schoolId: string;
  teacherId: string;
  teacherName?: string;
  title: string;
  instructions: string;
  subject: string;
  worksheetQuestions: { id: string; prompt: string; hint?: string }[];
  resources: { title: string; summary: string; downloadableText: string }[];
  dueDate: string;
  paperOptional: boolean;
  maxPoints: number;
  submission?: Submission | null;
}

export interface Submission {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  contentText: string;
  worksheetAnswers: Record<string, string>;
  attachmentName?: string | null;
  status: 'draft' | 'submitted' | 'returned';
  submittedAt?: string | null;
  updatedAt: string;
  version: number;
  feedback?: Feedback | null;
}

export interface Feedback {
  id: string;
  submissionId: string;
  teacherId: string;
  teacherName?: string;
  comment: string;
  gradeDisplay?: string | null;
  pointsEarned?: number | null;
  rubricNotes?: string | null;
  returnedAt: string;
}

export interface Announcement {
  id: string;
  schoolId: string;
  classroomId?: string | null;
  authorId: string;
  authorName?: string;
  audience: 'school' | 'class' | 'parents' | 'selected';
  title: string;
  body: string;
  priority: 'normal' | 'important';
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  category: string;
  title: string;
  body: string;
  linkRoute?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface MessageItem {
  id: string;
  schoolId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  recipientId: string;
  recipientName: string;
  recipientRole: UserRole;
  threadKey: string;
  body: string;
  moderationStatus: 'approved' | 'flagged' | 'blocked';
  isRead: boolean;
  createdAt: string;
}

export interface LearningPreference {
  id: string;
  studentId: string;
  subject: string;
  preferredFormat: 'visual' | 'step-by-step' | 'audio' | 'interactive-examples' | 'story-based';
  readingLevel: 'simplified' | 'standard' | 'enriched';
  pacing: 'gentle' | 'steady' | 'brisk';
  ttsEnabled: boolean;
  sttEnabled: boolean;
  language: string;
}

export interface LearningMemoryItem {
  id: string;
  studentId: string;
  category: 'helpful_method' | 'goal' | 'preference' | 'topic_progress';
  summary: string;
  helpfulMethod: string;
  consentGranted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MiraChatMessage {
  role: 'user' | 'mira';
  content: string;
  timestamp: string;
  safetyGuidance?: boolean;
  hintLevel?: number;
}

export interface FlawOrErrorModule {
  id: string;
  number: number;
  title: string;
  summary: string;
  supportiveIntro: string;
  teaches: string[];
  safeguardingNote?: string;
  sceneTheme: 'classroom' | 'courtyard' | 'hallway' | 'bedroom' | 'library' | 'sports';
  situationTitle: string;
  situationContext: string;
  characters: { name: string; role: string; color: string; x: number; z: number }[];
  choices: {
    id: string;
    label: string;
    characterResponse: string;
    consequencePreview: string;
    miraQuestion: string;
    pose: 'defensive' | 'open' | 'curious' | 'paused' | 'collaborative';
    isConstructive: boolean;
  }[];
  relatedFixIds: string[];
  reflectionPrompt: string;
  learnOneDoOneChallenge: string;
}

export interface FixOrCorrectionModule {
  id: string;
  number: number;
  title: string;
  summary: string;
  detailedExplanation: string;
  visualExamples: { setting: string; action: string; impact: string }[];
  practicePrompt: string;
  practiceOptions: { id: string; text: string; feedback: string; demonstratesSkill: boolean }[];
  scenarioPrompt: string;
  guidedQuestions: string[];
  applicationExercise: string;
  reflectionPrompt: string;
  connectedFlawIds: string[];
}

export interface BranchingScenario {
  id: string;
  category: 'School' | 'Friendship' | 'Responsibility' | 'Conflict' | 'Confidence';
  title: string;
  sceneTheme: 'classroom' | 'courtyard' | 'hallway' | 'bedroom' | 'library' | 'sports';
  summary: string;
  characters: { name: string; role: string; color: string; x: number; z: number }[];
  startStepId: string;
  steps: Record<
    string,
    {
      id: string;
      narrative: string;
      characterDialogue: { speaker: string; line: string; mood: 'neutral' | 'tense' | 'warm' | 'thoughtful' };
      miraPrompt: string;
      choices?: {
        id: string;
        label: string;
        nextStepId: string;
        consequenceNote: string;
        relevantFlawId?: string;
        relevantFixId?: string;
      }[];
      isEnding?: boolean;
      endingTakeaway?: string;
      relevantFlawIds?: string[];
      relevantFixIds?: string[];
    }
  >;
}

export interface PersonalReflection {
  id: string;
  studentId: string;
  entryType: 'daily' | 'weekly' | 'before_during_after' | 'learn_one_do_one';
  before: {
    whatHappened: string;
    thinking: string;
    feeling: string;
    availableChoices: string;
  };
  during: {
    decisionMade: string;
    influencedBy: string;
    couldDoDifferently: string;
    fixApplied: string;
  };
  after: {
    outcome: string;
    learned: string;
    tryNextTime: string;
    whereToApply: string;
  };
  flawId?: string | null;
  fixId?: string | null;
  isPrivate: boolean;
  createdAt: string;
}

export interface GrowthRecord {
  id: string;
  studentId: string;
  category: string;
  title: string;
  evidenceType: string;
  evidenceId?: string | null;
  timeframeTag: '30-day' | '60-day' | '90-day';
  documentedAt: string;
}

export interface DigitalBedroomState {
  studentId: string;
  wallColor: string;
  floorStyle: 'oak' | 'birch' | 'terrazzo' | 'woven-rug';
  lightingMode: 'morning' | 'afternoon' | 'cozy-lamp' | 'stargaze';
  privacyMode: 'private' | 'approved_friends' | 'invite_only' | 'shared_groups';
  furniture: PlacedObject[];
  collectibles: string[];
  updatedAt: string;
}

export interface PlacedObject {
  id: string;
  type:
    | 'bed'
    | 'desk'
    | 'bookshelf'
    | 'plant'
    | 'gaming_setup'
    | 'tv_stand'
    | 'music_station'
    | 'poster'
    | 'trophy_shelf'
    | 'arcade_cabinet'
    | 'bowling_lane'
    | 'skate_ramp'
    | 'workbench'
    | 'garden_bed'
    | 'treehouse_deck'
    | 'hoop'
    | 'lab_table'
    | 'sofa'
    | 'lamp';
  label: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  color: string;
}

export interface VirtualWorld {
  id: string;
  ownerStudentId: string;
  ownerName?: string;
  name: string;
  worldType:
    | 'arcade'
    | 'bowling_alley'
    | 'music_studio'
    | 'skate_park'
    | 'creative_workshop'
    | 'garden'
    | 'treehouse'
    | 'sports_arena'
    | 'gaming_lounge'
    | 'science_lab';
  theme: 'sunlit' | 'coastal' | 'botanical' | 'studio' | 'twilight';
  palette: { ground: string; sky: string; accent: string };
  privacyMode: 'private' | 'approved_friends' | 'invite_only' | 'shared_groups';
  objects: PlacedObject[];
  updatedAt: string;
}

export interface FriendConnection {
  id: string;
  studentId: string;
  friendStudentId: string;
  friendName: string;
  friendGrade?: string;
  status: 'pending' | 'approved' | 'blocked';
  guardianApproved: boolean;
  permissions: {
    allowRoomVisit: boolean;
    allowWorldVisit: boolean;
    allowCoopGames: boolean;
    allowSharedGoals: boolean;
  };
}

export interface BestieSharedGoal {
  id: string;
  creatorId: string;
  creatorName: string;
  partnerId?: string | null;
  partnerName?: string | null;
  title: string;
  goalType: 'study' | 'kindness' | 'creative' | 'habit' | 'teamwork';
  progressNotes: string;
  status: 'active' | 'completed';
  encouragements: { fromName: string; message: string; createdAt: string }[];
  createdAt: string;
}

export interface AchievementItem {
  id: string;
  studentId: string;
  category:
    | 'learning'
    | 'creative_design'
    | 'imaginative_world'
    | 'teamwork'
    | 'coolest_arcade'
    | 'growth_reflection';
  title: string;
  description: string;
  evidenceRef: string;
  weekLabel: string;
  creativeUnlockKey?: string | null;
  earnedAt: string;
}

export interface SafetyReport {
  id: string;
  reporterId: string;
  reporterName?: string;
  schoolId: string;
  category: 'bullying' | 'harassment' | 'threat' | 'inappropriate_message' | 'unauthorized_contact' | 'danger' | 'other';
  description: string;
  targetUserId?: string | null;
  status: 'RECEIVED' | 'UNDER REVIEW' | 'ESCALATED' | 'ACTION REQUIRED' | 'RESOLVED' | 'CLOSED';
  assignedTo?: string | null;
  resolutionNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

// Section 29 Project Control Center types
export type FeatureStatus =
  | 'NOT STARTED'
  | 'IN PROGRESS'
  | 'IMPLEMENTED'
  | 'VERIFIED'
  | 'FAILED'
  | 'BLOCKED'
  | 'REQUIRES APPROVAL';

export interface FeatureInventoryItem {
  id: string;
  featureName: string;
  phase: string;
  status: FeatureStatus;
  completedFunctionality: string;
  missingFunctionality: string;
  backendStatus: string;
  dbStatus: string;
  frontendStatus: string;
  testSummary: string;
  knownDefects: string;
  dependencies: string;
  evidence: string;
  updatedAt: string;
}

export interface AcceptanceTestResult {
  testId: string;
  suite: 'acceptance' | 'reporting';
  category: string;
  description: string;
  expectedResult: string;
  actualResult: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT TESTED';
  evidence: string;
  errorDetails?: string | null;
  outstandingDependency?: string | null;
  executedAt?: string | null;
}

export interface IssueRecord {
  id: string;
  description: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFORMATIONAL';
  affectedFeature: string;
  discoveredAt: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'IN PROGRESS' | 'RESOLVED_PENDING_RETEST' | 'VERIFIED_CLOSED';
  reproductionSteps: string;
  evidence: string;
  assignedOwner?: string | null;
  resolutionNotes?: string | null;
  verificationResult?: string | null;
}

export interface ApprovalRequest {
  id: string;
  changeType: string;
  title: string;
  reason: string;
  whatWillChange: string;
  consequences: string;
  status: 'REQUIRES APPROVAL' | 'APPROVED' | 'REJECTED';
  requestedBy: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  executionResult?: string | null;
  payloadJson?: string | null;
}

export interface AttendanceLog {
  id: string;
  studentId: string;
  schoolId: string;
  timetableEntryId?: string | null;
  attendanceDate: string;
  periodNum: number;
  classTitle: string;
  academyLocation: string;
  status: 'on_time' | 'present' | 'late' | 'excused';
  xpEarned: number;
  moodNote?: string | null;
  checkedInAt: string;
  verifiedBy?: string | null;
}

export interface AttendanceStreakSummary {
  studentId: string;
  currentStreak: number;
  longestStreak: number;
  totalCheckins: number;
  totalXp: number;
  level: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  lastCheckinDate?: string | null;
  streakBadge: string;
  todayDailyCheckedIn: boolean;
  checkedPeriodNumsToday: number[];
}

export interface SmartGoalStep {
  id: string;
  label: string;
  done: boolean;
}

export interface SmartGoal {
  id: string;
  studentId: string;
  title: string;
  specificDetail: string;
  measurableMetric: string;
  targetValue: number;
  currentValue: number;
  unitLabel: string;
  achievablePlan: string;
  relevantVision: string;
  targetDate: string;
  category: 'academic' | 'personal' | 'habit' | 'friendship' | 'creative';
  steps: SmartGoalStep[];
  status: 'active' | 'completed' | 'archived';
  linkedLoopId?: string | null;
  xpReward: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export interface CampusMapNode {
  id: string;
  kind: 'agenda_room' | 'campus_zone';
  periodNum?: number;
  title: string;
  locationName: string;
  teacherName?: string | null;
  startTime?: string;
  endTime?: string;
  x: number;
  y: number;
  accentColor: string;
  isCurrentPeriod: boolean;
  isNextPeriod: boolean;
  checkedInToday: boolean;
  hasException: boolean;
  exceptionNote?: string | null;
  isBreak?: boolean;
  category?: string;
}

export interface CampusMapData {
  schoolName: string;
  today: string;
  nodes: CampusMapNode[];
  currentPeriodId: string | null;
  nextPeriodId: string | null;
  checkedInCountToday: number;
  exceptionsCount: number;
}

