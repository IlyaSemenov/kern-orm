// Primary keys of a type and a column, whose type errors name the option that kern-orm requires.

import * as t from "kern-orm/types"

t.uuid.primaryKey()
t.uuid.columnName("form_id").primaryKey()
