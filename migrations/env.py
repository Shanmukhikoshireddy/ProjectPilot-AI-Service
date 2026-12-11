from alembic import context
from service.app.store import engine

with engine.begin() as c:
    context.configure(connection=c)
    context.run_migrations()
