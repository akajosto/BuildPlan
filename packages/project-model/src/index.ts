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
  wbs: WbsNode[];
  activities: Activity[];
  relationships: ActivityRelationship[];
  calendars: WorkCalendar[];
  baselines: Baseline[];
  statusUpdates: StatusUpdate[];
}

export interface WbsNode {
  id: UUID;
  code: string;
  name: string;
  parentId?: UUID;
  sortOrder: number;
}

export interface Activity {
  id: UUID;
  externalIds?: Record<string, string>;
  wbsId: UUID;
  code: string;
  name: string;
  duration: number;
  durationUnit: "day";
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
}

export interface Baseline {
  id: UUID;
  name: string;
  createdAt: string;
  data: Array<{ activityId: UUID; start: string; finish: string; duration: number }>;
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
