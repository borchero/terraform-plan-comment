import * as exec from '@actions/exec'
import type { StructuredPlanfile } from './planfile'
import { parsePlanfileJSON } from './planfile'

export type RenderedOutputs = {
  names: string[]
  content: string
}

export type RenderedPlan = {
  createdResources?: Record<string, string>
  updatedResources?: Record<string, string>
  recreatedResources?: Record<string, string>
  deletedResources?: Record<string, string>
  ephemeralResources?: Record<string, string>
  outputs?: RenderedOutputs
  importedCount?: number
}

export type ResourceCounts = {
  created: number
  updated: number
  recreated: number
  deleted: number
  ephemeral: number
  imported: number
}

export function summarize(plans: RenderedPlan[]): ResourceCounts {
  return plans.reduce<ResourceCounts>(
    (acc, plan) => ({
      created: acc.created + Object.keys(plan.createdResources ?? {}).length,
      updated: acc.updated + Object.keys(plan.updatedResources ?? {}).length,
      recreated: acc.recreated + Object.keys(plan.recreatedResources ?? {}).length,
      deleted: acc.deleted + Object.keys(plan.deletedResources ?? {}).length,
      ephemeral: acc.ephemeral + Object.keys(plan.ephemeralResources ?? {}).length,
      imported: acc.imported + (plan.importedCount ?? 0)
    }),
    { created: 0, updated: 0, recreated: 0, deleted: 0, ephemeral: 0, imported: 0 }
  )
}

export function summaryText(counts: ResourceCounts): string {
  return (
    `Resource Changes: ${counts.created} to create, ` +
    `${counts.updated} to update, ` +
    `${counts.recreated} to re-create, ` +
    `${counts.deleted} to delete, ` +
    `${counts.ephemeral} ephemeral, ` +
    `${counts.imported} to import.`
  )
}

export function planIsEmpty(plan: RenderedPlan): boolean {
  return (
    !plan.createdResources &&
    !plan.recreatedResources &&
    !plan.updatedResources &&
    !plan.deletedResources &&
    !plan.ephemeralResources &&
    !plan.outputs
  )
}

export function plansAreEmpty(plans: RenderedPlan[]): boolean {
  return plans.every(planIsEmpty)
}

type ResourceContent = {
  reason?: string
  lines: string[]
}

const TERRAFORM_DIFF_INDENTATION = 4

function extractResourceContent(name: string, humanReadablePlan: string): ResourceContent {
  const lines = humanReadablePlan.split('\n')

  // In the plan, find the resource with the appropriate name
  const resourceHeaderIndex = lines.findIndex((line) => line.startsWith(`  # ${name}`))
  if (resourceHeaderIndex < 0) {
    throw Error(`Resource '${name}' is modified but cannot be found in human-readable plan.`)
  }
  let resourceLineIndex = lines
    .slice(resourceHeaderIndex)
    .findIndex((line) => line.match(/.*[+-~⇄] (resource|ephemeral)/))
  if (resourceLineIndex < 0) {
    throw Error(`Resource block cannot be found for resource '${name}'.`)
  }
  resourceLineIndex += resourceHeaderIndex

  // Then, we can find the end of the resource block by search for the line with the closing
  // bracket
  const closingLineIndex = lines.slice(resourceLineIndex).findIndex((line) => line === '    }')
  if (closingLineIndex < 0) {
    throw Error(`Resource '${name}' cannot be properly extracted from the human-readable plan.`)
  }

  // Eventually, we return the *contents* of the resource block along with a reason (if available)
  let reason: string | undefined
  if (resourceLineIndex - resourceHeaderIndex > 1) {
    const match = lines[resourceLineIndex - 1].match(/\((.*)\)/)
    if (match) {
      reason = match[1]
    }
  }
  const result = lines.slice(resourceLineIndex + 1, resourceLineIndex + closingLineIndex)
  return { reason, lines: result }
}

function formatDiff(lines: string[], indentation: number): string {
  // All lines share the same base indentation so we can get rid of it.
  const aligned = lines.map((line) => line.slice(indentation))

  // If there are now any lines where we find a `+`, `-`, or `~` only after spaces, we move it to
  // the front.
  const diffSuitable = aligned.map((line) => {
    const matches = line.match(/^( +)([+-~])( .*)$/)
    if (matches?.length === 4 && matches[1].length === TERRAFORM_DIFF_INDENTATION) {
      return matches[2] + matches[1] + matches[3]
    }
    return line
  })

  // Finally, we need to replace all `~` with `!` if they are the first character
  const diffFinal = diffSuitable.map((line) => (line.startsWith('~') ? '!' + line.slice(1) : line))
  return '```diff\n' + diffFinal.join('\n') + '\n```'
}

function formatResourceContent(content: ResourceContent): string {
  const formatted = formatDiff(content.lines, 6)

  let result = formatted
  if (content.reason) {
    result = formatted + `\n\n_→ ${content.reason}_`
  }
  return result
}

function extractResources(
  names: string[],
  humanReadablePlan: string
): Record<string, string> | undefined {
  if (names.length === 0) {
    return undefined
  }
  return names.reduce(
    (acc, name) => {
      const content = extractResourceContent(name, humanReadablePlan)
      acc[name] = formatResourceContent(content)
      return acc
    },
    {} as Record<string, string>
  )
}

function extractOutputSections(humanReadablePlan: string): string[][] {
  const lines = humanReadablePlan.split('\n')
  return lines.flatMap((line, index) => {
    if (line !== 'Changes to Outputs:') {
      return []
    }

    // All output changes are indented, i.e. the section ends at the first unindented line. Empty
    // lines cannot be used as terminator since terragrunt strips them.
    const section = lines.slice(index + 1)
    const endIndex = section.findIndex((l) => l !== '' && !l.startsWith(' '))
    const content = endIndex < 0 ? section : section.slice(0, endIndex)
    while (content.length > 0 && content[content.length - 1] === '') {
      content.pop()
    }
    return [content]
  })
}

function extractOutputs(
  changedNames: string[],
  humanReadablePlan: string
): RenderedOutputs | undefined {
  // The human-readable plan may contain the outputs of multiple plans when using terragrunt. We
  // need to find the section which belongs to the plan with the given changes. Not all changed
  // outputs are necessarily listed: Terraform omits outputs where only the sensitivity changes.
  const candidates = extractOutputSections(humanReadablePlan)
    .map((lines) => ({
      names: lines.flatMap((line) => line.match(/^ {2}[+\-~] (\S+) += /)?.[1] ?? []),
      lines
    }))
    .filter(({ names }) => names.length > 0 && names.every((n) => changedNames.includes(n)))
    .sort((a, b) => b.names.length - a.names.length)
  if (candidates.length === 0) {
    return undefined
  }
  const { names, lines } = candidates[0]
  return { names, content: formatDiff(lines, 2) }
}

export function internalRenderPlan(
  structuredPlan: StructuredPlanfile,
  humanReadablePlan: string
): RenderedPlan {
  const resourceChanges = structuredPlan.resource_changes ?? []

  // Partition changes for output formatting and extract resources
  const createdResources = resourceChanges
    .filter((r) => r.change.actions.toString() === ['create'].toString())
    .map((r) => r.address)
  const updatedResources = resourceChanges
    .filter((r) => r.change.actions.toString() === ['update'].toString())
    .map((r) => r.address)
  const recreatedResources = resourceChanges
    .filter(
      (r) =>
        r.change.actions.toString() === ['delete', 'create'].toString() ||
        r.change.actions.toString() === ['create', 'delete'].toString()
    )
    .map((r) => r.address)
  const deletedResources = resourceChanges
    .filter((r) => r.change.actions.toString() === ['delete'].toString())
    .map((r) => r.address)
  const ephemeralResources = resourceChanges
    .filter((r) => r.change.actions.toString() === ['open'].toString())
    .map((r) => r.address)
  const importedCount = resourceChanges.filter((r) => r.change.importing !== undefined).length

  const changedOutputs = Object.entries(structuredPlan.output_changes ?? {})
    .filter(([, change]) => change.actions.toString() !== ['no-op'].toString())
    .map(([name]) => name)

  return {
    createdResources: extractResources(createdResources, humanReadablePlan),
    updatedResources: extractResources(updatedResources, humanReadablePlan),
    recreatedResources: extractResources(recreatedResources, humanReadablePlan),
    deletedResources: extractResources(deletedResources, humanReadablePlan),
    ephemeralResources: extractResources(ephemeralResources, humanReadablePlan),
    outputs: extractOutputs(changedOutputs, humanReadablePlan),
    importedCount: importedCount > 0 ? importedCount : undefined
  }
}

async function renderTerraformPlan({
  planfile,
  terraformCommand,
  options,
  humanReadablePlanfile
}: {
  planfile: string
  terraformCommand: string
  options: object
  humanReadablePlanfile: string
}): Promise<RenderedPlan[]> {
  const structuredPlanfile = await exec
    .getExecOutput(terraformCommand, ['show', '-json', planfile], options)
    .then((output) => {
      const jsonStart = output.stdout.indexOf('{')
      if (jsonStart === -1) throw new Error('No JSON found in planfile output')
      const jsonText = output.stdout.slice(jsonStart)
      return JSON.parse(jsonText)
    })
    .then((json) => parsePlanfileJSON(json))
  return [internalRenderPlan(structuredPlanfile, humanReadablePlanfile)]
}

async function renderTerragruntPlan({
  planfile,
  terraformCommand,
  options,
  humanReadablePlanfile
}: {
  planfile: string
  terraformCommand: string
  options: object
  humanReadablePlanfile: string
}): Promise<RenderedPlan[]> {
  const jsonPlans = await exec
    .getExecOutput(terraformCommand, ['show', '-json', planfile], options)
    .then((output) => output.stdout.split('\n'))
    .then((plans) => plans.filter((plan) => plan !== ''))
  return jsonPlans
    .map((plan) => JSON.parse(plan))
    .map((json) => parsePlanfileJSON(json))
    .map((structuredPlanfile) => internalRenderPlan(structuredPlanfile, humanReadablePlanfile))
}

export async function renderPlan({
  planfile,
  terraformCommand,
  workingDirectory
}: {
  planfile: string
  terraformCommand: string
  workingDirectory: string
}): Promise<RenderedPlan[]> {
  const options = {
    cwd: workingDirectory,
    silent: true
  }
  const humanReadablePlanfile = await exec
    .getExecOutput(terraformCommand, ['show', '-no-color', planfile], options)
    .then((output) => output.stdout)
  try {
    return await renderTerraformPlan({
      planfile,
      terraformCommand,
      options,
      humanReadablePlanfile
    })
  } catch (error) {
    if (error instanceof SyntaxError) {
      // if there is a SyntaxError while parsing JSON, there is a high chance that
      // we are dealing with an ndjson generated by terragrunt --all command
      return await renderTerragruntPlan({
        planfile,
        terraformCommand,
        options,
        humanReadablePlanfile
      })
    } else {
      // Re-throw unexpected errors
      throw error
    }
  }
}
