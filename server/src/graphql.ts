import {
  GraphQLBoolean,
  GraphQLFloat,
  GraphQLID,
  GraphQLInputObjectType,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLScalarType,
  GraphQLSchema,
  GraphQLString,
  type GraphQLFieldConfigMap,
  type GraphQLOutputType,
  type GraphQLInputFieldConfigMap,
} from 'graphql';
import { one, q } from './db.js';
import type { ContentType, Field } from './content.js';
import { queryEntries, serialize, type EntryRow } from './delivery.js';
import { camelCase, pascalCase, pluralize } from './util.js';

const JSONScalar = new GraphQLScalarType({ name: 'JSON', serialize: (v) => v });

const RichText = new GraphQLObjectType({
  name: 'AetherRichText',
  fields: { html: { type: GraphQLString }, text: { type: GraphQLString }, json: { type: JSONScalar } },
});

const Asset = new GraphQLObjectType({
  name: 'AetherAsset',
  fields: { url: { type: GraphQLString }, filename: { type: GraphQLString }, mime: { type: GraphQLString } },
});

const CollectionMeta = new GraphQLObjectType({ name: 'AetherCollectionMeta', fields: { count: { type: GraphQLInt } } });

const ProjectInfo = new GraphQLObjectType({
  name: 'AetherProject',
  fields: { name: { type: GraphQLString }, slug: { type: GraphQLString }, schemaVersion: { type: GraphQLInt } },
});

export interface GqlContext {
  canPreview: boolean;
}

const cache = new Map<string, { version: number; schema: GraphQLSchema }>();

const SCALAR_FILTERABLE = new Set(['text', 'slug', 'select', 'number', 'boolean', 'date', 'longtext']);

export function buildSchema(project: { name: string; slug: string; schema_version: number }, types: ContentType[]) {
  const byId = new Map(types.map((t) => [t.id, t]));
  const objectTypes = new Map<string, GraphQLObjectType>();

  async function loadRefs(ids: string[], preview: boolean) {
    if (!ids.length) return [];
    const rows = await q<EntryRow>(
      `SELECT * FROM entries WHERE id = ANY($1::uuid[]) ${preview ? '' : 'AND published_data IS NOT NULL'}`,
      [ids],
    );
    const map = new Map(rows.map((r) => [r.id, r]));
    return ids
      .map((id) => map.get(id))
      .filter((r): r is EntryRow => !!r)
      .map((r) => ({ ...serialize(byId.get(r.type_id)!, r, preview), __preview: preview }));
  }

  function outputFor(f: Field): GraphQLOutputType {
    switch (f.type) {
      case 'number':
        return GraphQLFloat;
      case 'boolean':
        return GraphQLBoolean;
      case 'richtext':
        return RichText;
      case 'media':
        return Asset;
      case 'reference': {
        const ref = f.refTypeId ? objectTypes.get(f.refTypeId) : undefined;
        const base = ref ?? GraphQLID;
        return f.multiple ? new GraphQLList(new GraphQLNonNull(base)) : base;
      }
      default:
        return GraphQLString;
    }
  }

  for (const t of types) {
    objectTypes.set(
      t.id,
      new GraphQLObjectType({
        name: pascalCase(t.api_id),
        description: t.description || undefined,
        fields: () => {
          const fields: GraphQLFieldConfigMap<any, GqlContext> = {
            id: { type: new GraphQLNonNull(GraphQLID) },
            _status: { type: GraphQLString },
            _createdAt: { type: GraphQLString },
            _updatedAt: { type: GraphQLString },
            _publishedAt: { type: GraphQLString },
          };
          for (const f of t.fields) {
            const type = outputFor(f);
            const field: any = { type, description: f.helpText || undefined };
            if (f.type === 'reference' && f.refTypeId && byId.has(f.refTypeId)) {
              field.resolve = async (src: any) => {
                const v = src[f.apiId];
                const ids = ([] as string[]).concat(v ?? []).filter(Boolean);
                const rows = await loadRefs(ids, !!src.__preview);
                return f.multiple ? rows : rows[0] ?? null;
              };
            }
            fields[f.apiId] = field;
          }
          return fields;
        },
      }),
    );
  }

  const query: GraphQLFieldConfigMap<any, GqlContext> = {
    _project: {
      type: ProjectInfo,
      resolve: () => ({ name: project.name, slug: project.slug, schemaVersion: project.schema_version }),
    },
  };

  for (const t of types) {
    const obj = objectTypes.get(t.id)!;
    const P = pascalCase(t.api_id);
    const filterFields: GraphQLInputFieldConfigMap = {};
    for (const f of t.fields) if (SCALAR_FILTERABLE.has(f.type)) filterFields[f.apiId] = { type: GraphQLString };
    const filterType = Object.keys(filterFields).length ? new GraphQLInputObjectType({ name: `${P}Filter`, fields: filterFields }) : null;
    const listArgs: any = {
      limit: { type: GraphQLInt, defaultValue: 20 },
      offset: { type: GraphQLInt, defaultValue: 0 },
      orderBy: { type: GraphQLString, description: "Field apiId, prefix '-' for descending" },
      preview: { type: GraphQLBoolean, defaultValue: false, description: 'Return drafts (preview keys only)' },
    };
    if (filterType) listArgs.filter = { type: filterType };
    const pv = (args: any, ctx: GqlContext) => {
      if (args.preview && !ctx.canPreview) throw new Error('Draft content requires a preview key');
      return !!args.preview;
    };

    query[camelCase(t.api_id)] = {
      type: obj,
      args: { id: { type: new GraphQLNonNull(GraphQLID) }, preview: { type: GraphQLBoolean, defaultValue: false } },
      resolve: async (_s, args, ctx) => {
        const preview = pv(args, ctx);
        const row = await one<EntryRow>(
          `SELECT * FROM entries WHERE id = $1 AND type_id = $2 ${preview ? '' : 'AND published_data IS NOT NULL'}`,
          [args.id, t.id],
        );
        return row ? { ...serialize(t, row, preview), __preview: preview } : null;
      },
    };
    query[`all${pluralize(P)}`] = {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(obj))),
      args: listArgs,
      resolve: async (_s, args, ctx) => {
        const preview = pv(args, ctx);
        const { rows } = await queryEntries(t, { preview, limit: args.limit, offset: args.offset, filter: args.filter, order: args.orderBy });
        return rows.map((r) => ({ ...serialize(t, r, preview), __preview: preview }));
      },
    };
    query[`_all${pluralize(P)}Meta`] = {
      type: CollectionMeta,
      args: { preview: listArgs.preview, ...(filterType ? { filter: listArgs.filter } : {}) },
      resolve: async (_s, args, ctx) => {
        const preview = pv(args, ctx);
        const { total } = await queryEntries(t, { preview, limit: 1, filter: args.filter });
        return { count: total };
      },
    };
  }

  return new GraphQLSchema({ query: new GraphQLObjectType({ name: 'Query', fields: query }) });
}

export async function schemaForProject(projectId: string) {
  const project = await one('SELECT id, name, slug, schema_version FROM projects WHERE id = $1', [projectId]);
  if (!project) throw new Error('Project not found');
  const hit = cache.get(projectId);
  if (hit && hit.version === project.schema_version) return hit.schema;
  const types = await q<ContentType>('SELECT * FROM content_types WHERE project_id = $1 ORDER BY position, created_at', [projectId]);
  const schema = buildSchema(project, types);
  cache.set(projectId, { version: project.schema_version, schema });
  return schema;
}
