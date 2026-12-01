# Conditions of relations

A condition declared once on a relation, which every query through the relation applies without its own `where`, such as for the published posts of a user, as `where` of a relation of Drizzle ORM 1.0.0-rc.6 ([docs](https://orm.drizzle.team/docs/relations)) and `on` of a relation of Orchid ORM ([docs](https://github.com/romeerez/orchid-orm/blob/3302410cb48b02e7c65dec837862bc33250254fd/docs/src/guide/relations.md#on-relation-with-a-condition)) do.

- Decide which conditions a relation takes, such as only the values of columns or any condition of the related table.
