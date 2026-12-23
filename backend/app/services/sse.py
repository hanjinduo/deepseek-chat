import json


def format_sse(event: str, data: dict) -> str:
    """把单个事件序列化为 SSE 文本块。"""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
