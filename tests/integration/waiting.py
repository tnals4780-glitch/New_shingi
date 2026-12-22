"""Bounded polling for asynchronous dashboard operations."""
import time


def wait_for_status(client, path, ready, expected, timeout=60):
    deadline = time.monotonic() + timeout
    while True:
        response = client.get(path)
        response.raise_for_status()
        data = response.json()
        if ready(data['status']):
            return data
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise AssertionError(
                f'{path}: {timeout}s 동안 {expected} 대기, 마지막 상태={data["status"]}'
            )
        time.sleep(min(.1, remaining))


def wait_for_course(client, key):
    return wait_for_status(client, f'/api/courses/{key}', lambda status: status != 'generating',
                           '강좌 생성 종료', timeout=120)
