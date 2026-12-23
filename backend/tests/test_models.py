import re

from sqlalchemy.dialects import mysql
from sqlalchemy.schema import CreateTable

from app.models import Message


def test_message_content_columns_are_mediumtext_on_mysql():
    """32k 字符的长中文输入在 utf8mb4 下超过 TEXT 上限，MySQL 上必须使用 MEDIUMTEXT。"""
    ddl = str(CreateTable(Message.__table__).compile(dialect=mysql.dialect()))
    assert re.search(r"\bcontent\s+MEDIUMTEXT\b", ddl)
    assert re.search(r"\breasoning_content\s+MEDIUMTEXT\b", ddl)
