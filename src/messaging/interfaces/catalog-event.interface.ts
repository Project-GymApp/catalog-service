export type CatalogEvent =
  | 'catalog.plan.created'
  | 'catalog.plan.updated'
  | 'catalog.plan.archived'
  | 'catalog.plan.reactivated'
  | 'catalog.promotion.started'
  | 'catalog.promotion.ended';
