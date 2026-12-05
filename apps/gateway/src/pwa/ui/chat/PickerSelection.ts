import type { TOption } from "@bellaclaw/shared";
import { EEffort, type TChatProvider, type TModelChoice } from "../../model/Models";

// wanted made a choice providers allow: its provider if usable, else the first usable one; its
// model if that provider lists it, else the provider's first; its effort if the model supports it,
// else Medium if listed, else the first listed. Undefined when no usable provider lists a model
export function pickerSelection(
  wanted: TOption<TModelChoice>,
  providers: TChatProvider[],
): TOption<TModelChoice> {
  const usable = providers.filter((provider) => provider.isUsable && provider.models.length > 0);
  const provider = usable.find((candidate) => candidate.id === wanted?.providerId) ?? usable[0];

  if (provider === undefined) {
    return undefined;
  }

  const model =
    provider.models.find((candidate) => candidate.id === wanted?.model) ?? provider.models[0];

  if (model === undefined) {
    return undefined;
  }

  let effort: TOption<EEffort>;

  if (wanted !== undefined && model.efforts.includes(wanted.effort)) {
    effort = wanted.effort;
  } else if (model.efforts.includes(EEffort.Medium)) {
    effort = EEffort.Medium;
  } else {
    effort = model.efforts[0];
  }

  if (effort === undefined) {
    return undefined;
  }

  return { providerId: provider.id, model: model.id, effort };
}
