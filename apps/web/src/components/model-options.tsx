import type { ModelChoice } from '@juben/contract'

/** 「用哪个模型」里的选项，第一个就是先选好的。 */
export const ModelOptions = ({ models }: { models: ModelChoice[] }) =>
  models.map(({ key, name }) => (
    <option key={key} value={key}>
      {name}
    </option>
  ))
