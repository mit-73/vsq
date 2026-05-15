import { QueryParams, HandlerContext } from '../types';
import { handleFind } from './find';
import { handleTypeInfo } from './typeInfo';
import { handleSource } from './source';
import { handleReferences } from './references';
import { handleImplementors } from './implementors';
import { handleSubtypes } from './subtypes';
import { handleSupertypes } from './supertypes';
import { handleHierarchy } from './hierarchy';
import { handleCallers } from './callers';
import { handleCallees } from './callees';
import { handleErrors } from './errors';
import { handleRename } from './rename';
import { handleFormat } from './format';
import { handleOrganizeImports } from './organizeImports';
import { handleExplain } from './explain';
import { handleOverrides } from './overrides';
import { handleDeps } from './deps';
import { handleTests } from './tests';
import { handleStatus } from './status';
import { handleBatch } from './batch';
import { handleMap } from './map';
import { handleImpact } from './impact';
import { handleDiffScope } from './diffScope';
import { handleGrep } from './grep';
import { handleDocs } from './docs';

type Handler = (body: any, query: QueryParams, context?: HandlerContext) => Promise<any>;

export const handlers: Record<string, Handler> = {
  '/find': handleFind,
  '/type-info': handleTypeInfo,
  '/source': handleSource,
  '/references': handleReferences,
  '/implementors': handleImplementors,
  '/subtypes': handleSubtypes,
  '/supertypes': handleSupertypes,
  '/hierarchy': handleHierarchy,
  '/callers': handleCallers,
  '/callees': handleCallees,
  '/errors': handleErrors,
  '/rename': handleRename,
  '/format': handleFormat,
  '/organize-imports': handleOrganizeImports,
  '/explain': handleExplain,
  '/overrides': handleOverrides,
  '/deps': handleDeps,
  '/tests': handleTests,
  '/status': handleStatus,
  '/batch': handleBatch,
  '/map': handleMap,
  '/impact': handleImpact,
  '/diff-scope': handleDiffScope,
  '/grep': handleGrep,
  '/docs': handleDocs,
};
