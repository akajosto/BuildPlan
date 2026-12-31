export type UUID = string;
export type ProjectStatus = "planned" | "active" | "on-hold" | "completed" | "archived";
export type RelationshipType = "FS" | "SS" | "FF" | "SF";
export type ProgressMethod =
  | "duration"
  | "physical-percent"
  | "units-complete"
  | "milestones"
  | "weighted-milestones"
  | "earned-value";

export interface Project {
  schemaVersion: 1;
  id: UUID;
  code: string;
  name: string;
  description?: string;
  status: ProjectStatus;
  startDate: string;
  targetFinishDate?: string;
  dataDate?: string;
  scheduleProfile: "buildplan-native" | "microsoft-project" | "primavera-p6";
  /** Source project duration conversion setting; 1 day = this many minutes. */
  minutesPerDay?: number;
  minutesPerWeek?: number;
  daysPerMonth?: number;
  currencyCode?: string;
  currencySymbol?: string;
  currencyDigits?: number;
  currencySymbolPosition?: "before" | "after" | "before-with-space" | "after-with-space";
  wbs: WbsNode[];
  activities: Activity[];
  relationships: ActivityRelationship[];
  calendars: WorkCalendar[];
  resources?: Resource[];
  assignments?: ResourceAssignment[];
  baselines: Baseline[];
  statusUpdates: StatusUpdate[];
}

export interface WbsNode {
  id: UUID;
  code: string;
  name: string;
  parentId?: UUID;
  sortOrder: number;
  /** Imported source cost rolled up or recorded on this WBS node. */
  plannedCost?: number;
}

export interface Activity {
  id: UUID;
  externalIds?: Record<string, string>;
  wbsId: UUID;
  code: string;
  name: string;
  duration: number;
  durationUnit: "day";
  plannedStart?: string;
  plannedFinish?: string;
  /** Source planned activity cost; currency is defined at project level. */
  plannedCost?: number;
  /** Source scheduler slack values, retained in project-day units for audit. */
  sourceTotalSlackDays?: number;
  sourceFreeSlackDays?: number;
  sourceCritical?: boolean;
  calendarId?: UUID;
  constraint?: { type: "must-start-on" | "start-no-earlier-than" | "finish-no-later-than"; date: string };
  deadline?: string;
  progressMethod: ProgressMethod;
  plannedPhysicalQuantity?: number;
  actualPhysicalQuantity?: number;
  actualStart?: string;
  actualFinish?: string;
  percentComplete: number;
  physicalPercentComplete: number;
  remainingDuration?: number;
  notes?: string;
}

export interface ActivityRelationship {
  id: UUID;
  predecessorId: UUID;
  successorId: UUID;
  type: RelationshipType;
  lag: number;
  lagUnit: "day";
}

export interface WorkCalendar {
  id: UUID;
  name: string;
  workingWeekdays: number[];
  holidays: string[];
  exceptions: Array<{ date: string; working: boolean }>;
  baseCalendarId?: UUID;
  defaultCalendar?: boolean;
  /** Effective source duration conversion setting for this calendar. */
  minutesPerDay?: number;
  weeklyPattern?: Array<{
    dayOfWeek: string;
    dayType: string;
    workingHours: Array<{ start: string; end: string }>;
  }>;
  dateRanges?: Array<{
    name?: string;
    fromDate?: string;
    toDate?: string;
    working: boolean;
    workingHours: Array<{ start: string; end: string }>;
  }>;
}

export interface Resource {
  id: UUID;
  externalIds?: Record<string, string>;
  parentId?: UUID;
  code?: string;
  name: string;
  type: "work" | "material" | "cost" | "unknown";
  defaultUnits?: number;
  maxUnits?: number;
  standardRateAmount?: number;
  calendarId?: UUID;
  notes?: string;
}

export interface ResourceAssignment {
  id: UUID;
  externalIds?: Record<string, string>;
  activityId: UUID;
  resourceId: UUID;
  units: number;
  workDays: number;
  actualWorkDays: number;
  remainingWorkDays: number;
  cost?: number;
  start?: string;
  finish?: string;
  notes?: string;
}

export interface Baseline {
  id: UUID;
  name: string;
  baselineNumber?: number;
  recordedDate?: string;
  createdAt?: string;
  data: Array<{
    activityId: UUID;
    start?: string;
    finish?: string;
    duration?: number;
    work?: number;
    cost?: number;
  }>;
}

export interface StatusUpdate {
  id: UUID;
  dataDate: string;
  createdAt: string;
  author?: string;
  activityUpdates: Array<{
    activityId: UUID;
    actualStart?: string;
    actualFinish?: string;
    percentComplete: number;
    physicalPercentComplete: number;
    actualQuantity?: number;
    remainingDuration?: number;
    narrative?: string;
  }>;
}
