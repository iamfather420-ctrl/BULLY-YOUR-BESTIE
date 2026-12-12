export type UserRole = 'student' | 'teacher' | 'parent' | 'school' | 'guest' | 'admin';

export type AppSection =
  | 'student-home'
  | 'agenda'
  | 'classes'
  | 'assignments'
  | 'homework'
  | 'mira'
  | 'mira-library'
  | 'learning-journey'
  | 'flaws-or-errors'
  | 'fixes-or-corrections'
  | 'scenarios'
  | 'growth-journey'
  | 'bestie-accountability'
  | 'virtual-academy'
  | 'digital-bedroom'
  | 'avatar-studio'
  | 'shop-inventory'
  | 'story-missions'
  | 'classroom-whiteboard'
  | 'school-video-board'
  | 'my-world'
  | 'world-builder'
  | 'arcade'
  | 'friends'
  | 'achievements'
  | 'notifications'
  | 'messages'
  | 'teacher-portal'
  | 'school-portal'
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
  isLibrarian?: boolean;
  librarianTitle?: string | null;
  isAppAdmin?: boolean;
  isGuestDemo?: boolean;
  isRealAccount?: boolean;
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
  hairStyle: 'short' | 'curly' | 'braids' | 'bob' | 'bun' | 'waves' | 'locs' | 'spiky';
  hairColor: string;
  faceExpression?: 'friendly' | 'confident' | 'curious' | 'focused' | 'joyful';
  outfitStyle: 'hoodie' | 'jacket' | 'sweater' | 'sport' | 'artist' | 'varsity' | 'blazer';
  outfitColor: string;
  bottomStyle?: 'jeans' | 'joggers' | 'cargo' | 'pleated' | 'shorts' | 'skirt';
  bottomColor?: string;
  shoeStyle?: 'sneakers' | 'hightops' | 'boots' | 'loafers';
  shoeColor?: string;
  accessory: 'none' | 'glasses' | 'headphones' | 'cap' | 'backpack' | 'smartwatch';
  pose?: 'idle' | 'wave' | 'confident' | 'study' | 'celebrate';
  miraName: string;
  miraStyle: 'warm-mentor' | 'curious-explorer' | 'calm-coach' | 'creative-guide';
  miraOutfit: 'sage-blazer' | 'cobalt-cardigan' | 'amber-vest' | 'slate-tunic';
  miraHair: 'wavy-bob' | 'high-bun' | 'short-crop' | 'braided';
  miraAccessory: 'lapel-pin' | 'reading-glasses' | 'notebook' | 'star-badge';
  miraVoice: 'clear-warm' | 'bright-steady' | 'calm-gentle';
  miraTone: 'encouraging' | 'step-by-step' | 'playful-curious' | 'concise';
  miraInterests: string[];
}

export interface SavedOutfitPreset {
  id: string;
  studentId: string;
  slotName: string;
  skinTone: string;
  hairStyle: AvatarConfig['hairStyle'];
  hairColor: string;
  faceExpression: NonNullable<AvatarConfig['faceExpression']>;
  outfitStyle: AvatarConfig['outfitStyle'];
  outfitColor: string;
  bottomStyle: NonNullable<AvatarConfig['bottomStyle']>;
  bottomColor: string;
  shoeStyle: NonNullable<AvatarConfig['shoeStyle']>;
  shoeColor: string;
  accessory: AvatarConfig['accessory'];
  pose: NonNullable<AvatarConfig['pose']>;
  isActive: boolean;
  updatedAt: string;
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
  mood?: 'warm' | 'curious' | 'encouraging' | 'celebratory' | 'calm' | 'excited';
  sceneAtmosphere?: string;
  interactiveChoices?: string[];
  immersionLevel?: 'core' | 'immersive' | 'high-creativity' | 'combo';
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
    | 'lamp'
    | 'stone_block'
    | 'wood_wall'
    | 'glass_wall'
    | 'roof_gable'
    | 'stair_ramp'
    | 'bridge_deck'
    | 'portal_blue'
    | 'portal_orange'
    | 'glow_lantern'
    | 'house_wing'
    | 'jump_pad'
    | 'trophy_pedestal';
  label: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  color: string;
  scale?: number;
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
  kind: 'agenda_room' | 'campus_zone' | 'walkway_junction';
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
  isBlocked?: boolean;
  blockReason?: string | null;
  isBreak?: boolean;
  category?: string;
}

export interface CampusMapEdge {
  id: string;
  from: string;
  to: string;
  walkwayName: string;
  walkwayType: 'quad_path' | 'courtyard_ring' | 'colonnade' | 'wing_access';
  distanceMeters: number;
  accessible: boolean;
  accessibilityNote?: string | null;
  blocked: boolean;
  blockReason?: string | null;
}

export interface CampusRouteStep {
  stepNumber: number;
  fromNodeId: string;
  toNodeId: string;
  edgeId: string;
  walkwayName: string;
  instruction: string;
  distanceMeters: number;
}

export interface CampusRouteResult {
  fromNodeId: string;
  toNodeId: string;
  fromTitle: string;
  toTitle: string;
  reachable: boolean;
  pathNodeIds: string[];
  pathEdgeIds: string[];
  waypoints: Array<{ id: string; title: string; x: number; y: number }>;
  steps: CampusRouteStep[];
  totalDistanceMeters: number;
  estimatedWalkSeconds: number;
  detourActive: boolean;
  accessibleOnly: boolean;
  accessibilitySummary?: string;
  unreachableReason?: string | null;
}

export interface CampusMapData {
  schoolName: string;
  today: string;
  nodes: CampusMapNode[];
  edges: CampusMapEdge[];
  blockedEdgeIds: string[];
  blockedNodeIds: string[];
  activeRoute: CampusRouteResult | null;
  currentPeriodId: string | null;
  nextPeriodId: string | null;
  checkedInCountToday: number;
  exceptionsCount: number;
}

export type BadgeCategory =
  | 'attendance'
  | 'goals'
  | 'growth'
  | 'affirmations'
  | 'arcade'
  | 'creative'
  | 'friendship';

export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface GamificationBadge {
  key: string;
  title: string;
  description: string;
  category: BadgeCategory;
  tier: BadgeTier;
  iconKey: string;
  xpReward: number;
  progressCurrent: number;
  progressTarget: number;
  progressLabel: string;
  unlocked: boolean;
  unlockedAt?: string | null;
  equipped: boolean;
}

export interface BadgesSummary {
  unlockedCount: number;
  totalCount: number;
  equippedBadge: GamificationBadge | null;
  recentBadges: GamificationBadge[];
}

export type AffirmationCategory = 'confidence' | 'focus' | 'kindness' | 'resilience' | 'creativity';

export interface DailyAffirmation {
  id: string;
  text: string;
  category: AffirmationCategory;
  isCustom: boolean;
  isFavorite: boolean;
  claimedToday?: boolean;
  createdAt?: string;
}

export interface AffirmationsPayload {
  today: string;
  todayAffirmation: DailyAffirmation;
  claimedToday: boolean;
  todayReflectionNote?: string | null;
  affirmationStreak: number;
  totalClaimed: number;
  catalog: DailyAffirmation[];
  customAffirmations: DailyAffirmation[];
}

export interface TodayAffirmationSummary {
  todayAffirmation: DailyAffirmation;
  claimedToday: boolean;
  affirmationStreak: number;
  totalClaimed: number;
}

export type SmartSearchResultType =
  | 'section'
  | 'timetable'
  | 'class'
  | 'assignment'
  | 'smart_goal'
  | 'loop_breaker'
  | 'badge'
  | 'affirmation'
  | 'curriculum_flaw'
  | 'curriculum_fix'
  | 'scenario'
  | 'world'
  | 'announcement'
  | 'friend'
  | 'library_book';

export interface SmartSearchResult {
  id: string;
  type: SmartSearchResultType;
  title: string;
  subtitle: string;
  categoryLabel: string;
  targetSection: AppSection;
  meta?: Record<string, string>;
}

// --- TEACHER PROXIMITY ATTENDANCE ---
export interface TeacherDevice {
  id: string;
  teacherId: string;
  schoolId: string;
  deviceLabel: string;
  bleIdentifier: string;
  deviceFingerprint: string;
  isActive: boolean;
  registeredAt: string;
  lastSeenAt?: string | null;
  revokedAt?: string | null;
  replacedByDeviceId?: string | null;
  reenrollmentRequired?: boolean;
}

export interface ProximitySession {
  id: string;
  schoolId: string;
  classroomId: string;
  classroomName?: string;
  teacherId: string;
  teacherName?: string;
  teacherDeviceId: string;
  teacherDeviceLabel?: string;
  scheduleTitle: string;
  roomCode: string;
  bleServiceUuid: string;
  beaconToken?: string; // NEVER exposed to student-facing endpoints; owning teacher/admin only
  fallbackCode?: string; // Only exposed to owning teacher/admin
  rssiThreshold: number;
  verificationWindowMins: number;
  status: 'open' | 'closed';
  startedAt: string;
  expiresAt: string;
  closedAt?: string | null;
  verifiedCount?: number;
  studentVerified?: boolean;
  studentRecord?: ProximityAttendanceRecord | null;
}

export interface ProximityAttendanceRecord {
  id: string;
  sessionId: string;
  studentId: string;
  studentName?: string;
  classroomId: string;
  classroomName?: string;
  teacherId: string;
  verificationMethod: 'ble_proximity' | 'teacher_approved_code' | 'teacher_manual';
  verificationStatus: 'verified' | 'needs_teacher_review' | 'corrected' | 'excused';
  rssiDbm?: number | null;
  signalQuality?: string | null;
  deviceNote?: string | null;
  hardwareAttested?: boolean;
  verifiedAt: string;
  correctedBy?: string | null;
  correctionReason?: string | null;
  correctedAt?: string | null;
}

// --- PARENT & GUARDIAN GPS VISIBILITY ---
export type LocationFreshnessStatus = 'CURRENT' | 'LAST_KNOWN' | 'STALE' | 'UNAVAILABLE';

export interface GuardianLocationSettings {
  id: string;
  guardianId: string;
  studentId: string;
  locationSharingEnabled: boolean;
  childNotifiedAt?: string | null;
  consentGrantedAt?: string | null;
  retentionHours: number;
  notifyOnEmergency: boolean;
  notifyOnAttendance: boolean;
  updatedAt: string;
}

export interface ChildLocationSnapshot {
  studentId: string;
  studentName: string;
  sharingEnabled: boolean;
  status: LocationFreshnessStatus;
  ageMinutes: number | null;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  batteryLevel: number | null;
  sourceType: string | null;
  capturedAt: string | null;
  expiresAt: string | null;
  reasonIfUnavailable: string | null;
  encryptionAtRest: string;
  keyVersion?: string | null;
}

// --- EMERGENCY CHILD LOCATION & RECOVERY ---
export interface SafeguardingDesignation {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  schoolId: string;
  roleTitle: string;
  canActivateEmergency: boolean;
  canViewEmergencyGps: boolean;
  designatedBy: string;
  active: boolean;
  createdAt: string;
  revokedAt?: string | null;
}

export interface EmergencyTimelineEvent {
  id: string;
  incidentId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
  eventType: string;
  summary: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

export interface EmergencyIncident {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  reportedById: string;
  reportedByName: string;
  reportedByRole: string;
  status: 'ACTIVE' | 'ESCALATED' | 'RESOLVED' | 'CLOSED';
  severity: 'HIGH' | 'CRITICAL';
  reason: string;
  lastConfirmedClassroom: string | null;
  lastVerifiedAttendanceAt: string | null;
  lastVerifiedMethod: string | null;
  emergencyServicesAdvised: boolean;
  accessExpiresAt: string;
  createdAt: string;
  escalatedAt?: string | null;
  closedAt?: string | null;
  closedById?: string | null;
  closureNotes?: string | null;
  timeline: EmergencyTimelineEvent[];
  checklist?: EmergencyChecklistItem[];
  childDeviceStatus?: ChildDeviceTelemetry | null;
}

export interface EmergencyChecklistItem {
  id: string;
  incidentId: string;
  stepKey: string;
  stepLabel: string;
  stage: number;
  isCompleted: boolean;
  completedById: string | null;
  completedByName: string | null;
  completedAt: string | null;
  notes: string | null;
}

export interface EmergencyHandoffReport {
  generatedAt: string;
  incidentId: string;
  schoolName: string;
  studentName: string;
  studentGrade: string;
  status: string;
  severity: string;
  reportedBy: string;
  reportedAt: string;
  reason: string;
  lastConfirmedClassroom: string | null;
  lastVerifiedAttendanceAt: string | null;
  lastVerifiedMethod: string | null;
  deviceTelemetry: ChildDeviceTelemetry | null;
  checklistSummary: { completed: number; total: number; items: EmergencyChecklistItem[] };
  timelineCount: number;
  timeline: EmergencyTimelineEvent[];
  guardianNotifiedCount: number;
  locationAccessPolicyNote: string;
  emergencyServicesGuidance: string;
}

export interface TeacherBleSpec {
  protocolVersion: string;
  serviceUuid: string;
  beaconTokenCharacteristicUuid: string;
  sessionMetaCharacteristicUuid: string;
  defaultRssiThresholdDbm: number;
  defaultWindowMins: number;
  recommendedRotationMins: number;
  browserSupportNote: string;
}

export interface BleCapabilities {
  webBluetoothSupported: boolean;
  bluetoothAdapterAvailable: boolean;
  peripheralAdvertisingSupported: boolean;
  platformNote: string;
}

export interface ChildDeviceTelemetry {
  id: string;
  studentId: string;
  deviceLabel: string;
  platform: string;
  gpsPermissionState: 'unknown' | 'prompt' | 'granted' | 'denied' | 'unavailable';
  bleCapable: boolean;
  lastBatteryLevel: number | null;
  lastSeenAt: string;
  isActive: boolean;
}

export interface LocationConsentLedgerEntry {
  id: string;
  guardianId: string;
  guardianName?: string;
  studentId: string;
  action: 'GRANTED' | 'REVOKED' | 'RETENTION_UPDATED' | 'HISTORY_PURGED';
  retentionHours: number;
  childNotifiedAt: string | null;
  createdAt: string;
}

export interface GuardianSafeZone {
  id: string;
  guardianId: string;
  studentId: string;
  zoneName: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  alertOnExit: boolean;
  isActive: boolean;
  distanceMeters?: number | null;
  isChildInside?: boolean | null;
  createdAt: string;
}

export interface GpsSchemaSummary {
  schemaVersion: number;
  encryptionAlgorithm: string;
  encryptionKeySource: 'env' | 'unconfigured' | 'invalid';
  encryptionConfigured?: boolean;
  activeKeyVersion?: string | null;
  loadedKeyVersions?: string[];
  tables: Array<{ name: string; purpose: string; rowCount: number; encryptedAtRest: boolean }>;
  defaultRetentionHours: number;
  zeroFakeCoordinatesEnforced: boolean;
}

export interface TamperEvidentAuditRecord {
  seq: number;
  id: string;
  actorId: string | null;
  actorRole: string | null;
  schoolId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  reason: string | null;
  resultSummary: string | null;
  prevHash: string;
  eventHash: string;
  createdAt: string;
}

export type PermissionKey =
  | 'student:dashboard'
  | 'student:attendance'
  | 'student:goals'
  | 'student:mira'
  | 'student:worlds'
  | 'student:privacy'
  | 'student:location_report'
  | 'teacher:classrooms'
  | 'teacher:assignments'
  | 'teacher:grading'
  | 'teacher:proximity_attendance'
  | 'teacher:devices'
  | 'parent:linked_students'
  | 'parent:gps_visibility'
  | 'parent:consent_manage'
  | 'emergency:activate'
  | 'emergency:view_gps'
  | 'emergency:manage_incidents'
  | 'school:manage'
  | 'app_admin:edit'
  | 'admin:control_center'
  | 'admin:audit_read'
  | 'admin:tests_run'
  | 'rbac:manage'
  | 'tenant:manage'
  | 'api_keys:manage'
  | 'tenant:api_read';

export interface TenantPolicySummary {
  schoolId: string;
  orgId: string;
  schoolName: string;
  orgName: string;
  tenantSlug: string;
  joinCode: string;
  isolationMode: 'strict' | 'federated';
  apiAccessEnabled: boolean;
  sessionTtlHours: number;
  allowedEmailDomains: string[];
  activeUsers: number;
  activeClassrooms: number;
  activeApiKeys: number;
  updatedAt: string;
}

export interface RbacRoleInfo {
  roleKey: UserRole;
  displayName: string;
  description: string;
  hierarchyLevel: number;
  permissions: Array<{
    permissionKey: PermissionKey;
    resource: string;
    action: string;
    description: string;
  }>;
}

export interface AuthSessionRecord {
  jti: string;
  userId: string;
  schoolId: string;
  roleAtIssue: UserRole;
  userAgent: string | null;
  ipAddress: string | null;
  issuedAt: string;
  expiresAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  isCurrent?: boolean;
}

export interface SchoolApiKeyRecord {
  id: string;
  schoolId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  createdBy: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  isActive: boolean;
}

export interface TenantUserSummary {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  schoolId: string;
  orgId: string;
  isActive: boolean;
  createdAt: string;
  activeSessions: number;
  assignedRoles: UserRole[];
}

// --- MIRA'S LEARNING LIBRARY & STIGMA-FREE LITERACY ---
export type ReadingStage = 'early' | 'developing' | 'confident' | 'older';

export interface LibraryBookPage {
  pageNum: number;
  heading?: string;
  text: string;
  focusWords?: string[];
  readingTip?: string;
}

export interface LibraryPhonicsWord {
  word: string;
  syllables: string[];
  phonemes: string[];
  hint: string;
  isSightWord?: boolean;
}

export interface LibraryComprehensionQuestion {
  id: string;
  prompt: string;
  choices: string[];
  correctIndex: number;
  gentleHint: string;
  celebrationNote: string;
}

export interface LibraryBook {
  id: string;
  schoolId: string;
  title: string;
  subtitle: string;
  author: string;
  readingStage: ReadingStage;
  skillFocus: string;
  category: string;
  estimatedMinutes: number;
  coverImageKey: 'early' | 'developing' | 'confident' | 'older' | 'hero';
  summary: string;
  pages: LibraryBookPage[];
  phonicsWords: LibraryPhonicsWord[];
  comprehension: LibraryComprehensionQuestion[];
  isPublished: boolean;
  curatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryReadingList {
  id: string;
  schoolId: string;
  title: string;
  description: string;
  readingStage: ReadingStage | 'all';
  bookIds: string[];
  activityPrompt: string;
  curatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentReadingProgress {
  bookId: string;
  pagesRead: number;
  totalPages: number;
  wordsPracticed: string[];
  comprehensionScore?: number | null;
  comprehensionTotal?: number | null;
  completedAt?: string | null;
  lastReadAt: string;
}

// --- AFTER-SCHOOL FRIEND ROOM VISITING & LIVE HANGOUT ---
export interface RoomVisitorPresence {
  studentId: string;
  displayName: string;
  outfitColor: string;
  skinTone: string;
  hairColor: string;
  statusNote: string;
  joinedAt: string;
  lastSeenAt: string;
}

export interface RoomHangoutEvent {
  id: string;
  roomOwnerId: string;
  actorId: string;
  actorName: string;
  actionType: 'arrived' | 'wave' | 'high_five' | 'admire_trophy' | 'study_jam' | 'portal_visit' | 'guestbook_note';
  message: string;
  createdAt: string;
}

export interface RoomGuestbookNote {
  id: string;
  roomOwnerId: string;
  authorId: string;
  authorName: string;
  note: string;
  sticker: string;
  createdAt: string;
}

export interface FriendRoomShowcase {
  ownerAchievements: Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    earnedAt: string;
  }>;
  ownerBadges: Array<{
    key: string;
    title: string;
    tier: string;
  }>;
  ownerAvatar: {
    outfitColor: string;
    skinTone: string;
    hairColor: string;
  };
  ownerWorldSummary: {
    worldCount: number;
    primaryWorldId: string | null;
    primaryWorldName: string | null;
    blockCount: number;
    hasPortals: boolean;
  };
}

// --- VIRTUAL ARCADE TERMINAL & SCHOOL-APPROVED GOOGLE PLAY HUB ---
export interface ArcadePlayApp {
  id: string;
  schoolId: string;
  title: string;
  developer: string;
  category: string;
  ageRating: string;
  description: string;
  playUrl: string;
  packageId: string;
  terminalGameKey: 'portal-hopper' | 'voxel-fort' | 'kart-dash' | 'logic-circuit' | 'rocket-coop' | 'pattern-pulse';
  accentColor: string;
  approvedBy: string | null;
  createdAt: string;
}

// --- VIRTUAL ECONOMY, SHOP & INVENTORY ---
export interface ShopCatalogItem {
  id: string;
  category: 'outfit' | 'furniture' | 'room_unlock' | 'accessory' | 'collectible';
  itemKey: string;
  name: string;
  description: string;
  priceCredits: number;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  previewColor: string;
  meta: Record<string, string>;
  owned?: boolean;
  equipped?: boolean;
}

export interface EconomyLedgerEntry {
  id: string;
  studentId: string;
  deltaCredits: number;
  balanceAfter: number;
  reason: string;
  refType: string;
  refId?: string | null;
  createdAt: string;
}

// --- DYNAMIC STORY & MISSION ENGINE ---
export interface StoryChoice {
  id: string;
  label: string;
  npcMood: 'warm' | 'curious' | 'encouraged' | 'proud' | 'thoughtful';
  npcReply: string;
  outcomeSummary: string;
  xpReward: number;
  creditReward: number;
  unlockItemKey?: string;
}

export interface StoryChapter {
  id: string;
  location: string;
  title: string;
  npcName: string;
  npcRole: string;
  npcAccentColor: string;
  scenePrompt: string;
  choices: StoryChoice[];
  completedChoiceId?: string | null;
  completedAt?: string | null;
}

export interface StudentMission {
  id: string;
  title: string;
  description: string;
  category: 'campus' | 'bedroom' | 'friendship' | 'learning' | 'arcade';
  targetSection: AppSection;
  xpReward: number;
  creditReward: number;
  status: 'active' | 'completed';
  completedAt?: string | null;
}

// --- INTERACTIVE CLASSROOM WHITEBOARD ---
export interface WhiteboardStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

export interface ClassroomWhiteboard {
  classroomId: string;
  classroomName?: string;
  subject?: string;
  roomCode?: string;
  schoolId: string;
  updatedBy: string;
  updatedByName: string;
  lessonTitle: string;
  notesMarkdown: string;
  assignmentSummary: string;
  practiceQuestions: Array<{ id: string; prompt: string; hint: string }>;
  drawingStrokes: WhiteboardStroke[];
  activeDiagram: 'none' | 'fraction-bars' | 'bridge-truss' | 'story-arc' | 'solar-cycle';
  updatedAt: string;
}

// --- SCHOOL VIDEO BOARD (BROADCAST SYSTEM) ---
export interface BroadcastScene {
  id: string;
  heading: string;
  narration: string;
  visualCaption: string;
  accentColor: string;
  durationSec: number;
}

export interface SchoolVideoBoardItem {
  id: string;
  schoolId: string;
  authorId: string;
  authorName: string;
  category: 'announcement' | 'sports' | 'event' | 'schedule' | 'educational_video';
  title: string;
  subtitle: string;
  description: string;
  scheduleLabel: string;
  eventDate: string;
  audience: 'all' | 'students' | 'parents' | 'teachers';
  mediaTheme: 'royal-violet' | 'stadium-gold' | 'science-emerald' | 'arts-rose' | 'campus-sky';
  scenes: BroadcastScene[];
  linkedLessonId?: string | null;
  isPinned: boolean;
  isActive: boolean;
  createdAt: string;
}

// --- TEACHER AI EDUCATIONAL VIDEO & LESSON STUDIO ---
export interface VideoLessonScene {
  sceneNumber: number;
  title: string;
  visualPrompt: string;
  diagramType: 'concept-map' | 'step-visual' | 'real-world' | 'recap';
  narrationScript: string;
  keyTakeaway: string;
  durationSec: number;
}

export interface VideoLessonCheckpoint {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface TeacherVideoLesson {
  id: string;
  schoolId: string;
  classroomId: string;
  classroomName?: string;
  teacherId: string;
  teacherName: string;
  title: string;
  subject: string;
  learningLevel: 'Foundational' | 'Grade-Level' | 'Enriched';
  instructions: string;
  scenes: VideoLessonScene[];
  quiz: VideoLessonCheckpoint[];
  publishedToClassroom: boolean;
  publishedToVideoBoard: boolean;
  completionCount?: number;
  studentCompleted?: boolean;
  studentScore?: number | null;
  createdAt: string;
  updatedAt: string;
}

// --- APP ADMIN STUDIO CONFIG ---
export interface AppAdminConfig {
  id: string;
  appName: string;
  tagline: string;
  accentTheme: 'obsidian-violet' | 'royal-indigo' | 'emerald-horizon';
  heroBannerNote: string;
  maintenanceNotice: string;
  featureFlags: {
    avatarStudioEnabled: boolean;
    schoolVideoBoardEnabled: boolean;
    classroomWhiteboardEnabled: boolean;
    teacherVideoStudioEnabled: boolean;
    guestDemoEnabled: boolean;
    autoProximityAttendanceOnly: boolean;
  };
  updatedBy: string;
  updatedAt: string;
}



