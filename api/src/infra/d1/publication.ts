export const activeContractSql = `EXISTS (SELECT 1 FROM college_contracts
  WHERE college_id = colleges.id AND status = 'active'
  AND julianday(starts_at) <= julianday('now') AND julianday(ends_at) > julianday('now'))`
