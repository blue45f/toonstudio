/**
 * Browser compatibility shim for the dependency-free creator resource contract.
 * The canonical implementation lives in @toonstudio/contracts so API and web do
 * not import through one another's application boundary.
 */
export {
  RESOURCE_LABELS,
  STORY_FIELDS,
  STORY_LABELS,
  attributionMarkdown,
  dateOnly,
  deadlineCalendar,
  deadlineLabel,
  emptyWorkspace,
  httpsUrl,
  isProvider,
  parseCreatorAssetMetadata,
  parseDeadline,
  parseResource,
  parseSearchResult,
  parseWorkspace,
  recordOf,
  storyMarkdown,
  textOf,
} from "@toonstudio/contracts/creator-resources";
export type {
  CreatorAssetMetadata,
  CreatorResource,
  CreatorWorkspace,
  ResourceDailyViews,
  ResourceImportPermission,
  ResourceLicense,
  ResourceProvenanceReceipt,
  ResourceProvider,
  ResourceSearchResult,
  ResourceStatus,
  StoryField,
} from "@toonstudio/contracts/creator-resources";
