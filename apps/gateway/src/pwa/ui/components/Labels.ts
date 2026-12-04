import { EEffort, EModelRole, EServiceTier } from "../../model/Models";
import { EThemeMode } from "../../model/Settings";
import { strings } from "../../strings";

export const THEME_MODE_LABELS: Record<EThemeMode, string> = {
  [EThemeMode.System]: strings.theme_system,
  [EThemeMode.Light]: strings.theme_light,
  [EThemeMode.Dark]: strings.theme_dark,
};

export const EFFORT_LABELS: Record<EEffort, string> = {
  [EEffort.Off]: strings.effort_off,
  [EEffort.Minimal]: strings.effort_minimal,
  [EEffort.Low]: strings.effort_low,
  [EEffort.Medium]: strings.effort_medium,
  [EEffort.High]: strings.effort_high,
  [EEffort.Xhigh]: strings.effort_xhigh,
  [EEffort.Max]: strings.effort_max,
};

export const SERVICE_TIER_LABELS: Record<EServiceTier, string> = {
  [EServiceTier.Default]: strings.service_tier_default,
  [EServiceTier.Flex]: strings.service_tier_flex,
  [EServiceTier.Priority]: strings.service_tier_priority,
};

export const MODEL_ROLE_LABELS: Record<EModelRole, string> = {
  [EModelRole.Utility]: strings.role_utility,
  [EModelRole.Main]: strings.role_main,
  [EModelRole.Specialist]: strings.role_specialist,
  [EModelRole.SpecialistAccurate]: strings.role_specialist_accurate,
  [EModelRole.ScheduledTask]: strings.role_scheduled_task,
};
