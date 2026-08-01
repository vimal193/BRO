-- BRO · Migration 003: add "Pets" expense category
-- The shop sells hamsters, birds and cats alongside fish, so pet stock
-- needs its own line rather than sitting inside fish purchases.

INSERT INTO expense_categories (name, display_order, is_active)
SELECT 'Pets', 7, 1
WHERE NOT EXISTS (SELECT 1 FROM expense_categories WHERE name = 'Pets');
