#!/usr/bin/env python3
import argparse
import ast
import json
import sys
from typing import Any


DEFAULT_LEFT_NAMES = ["left", "l"]
DEFAULT_RIGHT_NAMES = ["right", "r"]


def main() -> int:
    parser = argparse.ArgumentParser(description="Pepper DSA Python AST validator")
    parser.add_argument("--file", required=True)
    parser.add_argument("--checks", required=True)
    parser.add_argument("--step", required=True)
    args = parser.parse_args()

    with open(args.file, "r", encoding="utf8") as handle:
        source = handle.read()
    with open(args.checks, "r", encoding="utf8") as handle:
        checks_config = json.load(handle)

    try:
        tree = ast.parse(source, filename=args.file)
    except SyntaxError as exc:
        return fail(["Syntax error before pattern checks could run."], f"{exc}")

    checks = checks_config.get("steps", {}).get(args.step, [])
    failures: list[str] = []

    for check in checks:
        message = run_check(tree, check)
        if message:
            failures.append(message)

    if failures:
        return fail(failures)

    print(json.dumps({"ok": True}))
    return 0


def fail(failures: list[str], details: str | None = None) -> int:
    print(json.dumps({
        "ok": False,
        "message": failures[0] if failures else "Pattern check failed.",
        "failures": failures,
        "details": details or "\n".join(failures),
    }))
    return 1


def run_check(tree: ast.Module, check: dict[str, Any]) -> str | None:
    check_type = check.get("type")
    function_name = check.get("function")
    function = find_function(tree, function_name) if function_name else None

    if check_type == "requireFunction":
        if not function:
            return check.get("message") or f"Define {function_name}."
        return None

    if not function:
        return check.get("message") or f"Define {function_name} before running this rep."

    if check_type == "requireTwoPointersOppositeBounds":
        return check_two_pointers(function, check)
    if check_type == "rejectRightLenExclusive":
        return check_reject_exclusive_right(function, check)
    if check_type == "requireWhileLoop":
        if not any(isinstance(node, ast.While) for node in ast.walk(function)):
            return check.get("message") or "Use a while loop for this pointer drill."
        return None
    if check_type == "requirePointerMoves":
        return check_pointer_moves(function, check)
    if check_type == "rejectSlicingShortcut":
        if has_reverse_slice(function):
            return check.get("message") or "No. Slicing skips the pointer movement this drill is training."
        return None
    if check_type == "rejectReverseBuiltins":
        if has_reverse_builtin(function):
            return check.get("message") or "No. Built-in reverse helpers skip the pointer movement this drill is training."
        return None

    return f"Unknown AST check type: {check_type}"


def find_function(tree: ast.Module, name: str | None) -> ast.FunctionDef | ast.AsyncFunctionDef | None:
    if not name:
        return None
    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name == name:
            return node
    return None


def check_two_pointers(function: ast.AST, check: dict[str, Any]) -> str | None:
    left_names = check.get("leftNames", DEFAULT_LEFT_NAMES)
    right_names = check.get("rightNames", DEFAULT_RIGHT_NAMES)
    sequence = check.get("sequence")

    left_found = False
    right_found = False
    for node in ast.walk(function):
        for target, value in assignment_pairs(node):
            if isinstance(target, ast.Name) and target.id in left_names and is_zero(value):
                left_found = True
            if isinstance(target, ast.Name) and target.id in right_names and is_len_minus_one(value, sequence):
                right_found = True

    if not left_found or not right_found:
        return check.get("message") or "Initialize two pointers at opposite bounds: left = 0 and right = len(x) - 1."
    return None


def check_reject_exclusive_right(function: ast.AST, check: dict[str, Any]) -> str | None:
    right_names = check.get("rightNames", DEFAULT_RIGHT_NAMES)
    sequence = check.get("sequence")
    for node in ast.walk(function):
        for target, value in assignment_pairs(node):
            if isinstance(target, ast.Name) and target.id in right_names and is_len_call(value, sequence):
                return check.get("message") or "No. right = len(x) is an exclusive bound; this drill wants right = len(x) - 1."
    return None


def check_pointer_moves(function: ast.AST, check: dict[str, Any]) -> str | None:
    left_names = check.get("leftNames", DEFAULT_LEFT_NAMES)
    right_names = check.get("rightNames", DEFAULT_RIGHT_NAMES)
    left_moves = False
    right_moves = False

    for node in ast.walk(function):
        if moves_name_forward(node, left_names):
            left_moves = True
        if moves_name_backward(node, right_names):
            right_moves = True

    if not left_moves or not right_moves:
        return check.get("message") or "Move both pointers in the loop."
    return None


def assignment_pairs(node: ast.AST) -> list[tuple[ast.AST, ast.AST]]:
    if isinstance(node, ast.Assign):
        return [(target, node.value) for target in node.targets]
    if isinstance(node, ast.AnnAssign) and node.value is not None:
        return [(node.target, node.value)]
    return []


def is_zero(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and node.value == 0


def is_one(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and node.value == 1


def is_len_minus_one(node: ast.AST, sequence: str | None) -> bool:
    return (
        isinstance(node, ast.BinOp)
        and isinstance(node.op, ast.Sub)
        and is_len_call(node.left, sequence)
        and is_one(node.right)
    )


def is_len_call(node: ast.AST, sequence: str | None) -> bool:
    if not (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "len"
        and len(node.args) == 1
    ):
        return False
    if sequence is None:
        return True
    arg = node.args[0]
    return isinstance(arg, ast.Name) and arg.id == sequence


def moves_name_forward(node: ast.AST, names: list[str]) -> bool:
    if isinstance(node, ast.AugAssign):
        return isinstance(node.target, ast.Name) and node.target.id in names and isinstance(node.op, ast.Add)
    if isinstance(node, ast.Assign) and len(node.targets) == 1:
        target = node.targets[0]
        return (
            isinstance(target, ast.Name)
            and target.id in names
            and isinstance(node.value, ast.BinOp)
            and isinstance(node.value.left, ast.Name)
            and node.value.left.id == target.id
            and isinstance(node.value.op, ast.Add)
        )
    return False


def moves_name_backward(node: ast.AST, names: list[str]) -> bool:
    if isinstance(node, ast.AugAssign):
        return isinstance(node.target, ast.Name) and node.target.id in names and isinstance(node.op, ast.Sub)
    if isinstance(node, ast.Assign) and len(node.targets) == 1:
        target = node.targets[0]
        return (
            isinstance(target, ast.Name)
            and target.id in names
            and isinstance(node.value, ast.BinOp)
            and isinstance(node.value.left, ast.Name)
            and node.value.left.id == target.id
            and isinstance(node.value.op, ast.Sub)
        )
    return False


def has_reverse_slice(function: ast.AST) -> bool:
    for node in ast.walk(function):
        if isinstance(node, ast.Subscript) and isinstance(node.slice, ast.Slice):
            return True
    return False


def has_reverse_builtin(function: ast.AST) -> bool:
    for node in ast.walk(function):
        if isinstance(node, ast.Call):
            if isinstance(node.func, ast.Attribute) and node.func.attr == "reverse":
                return True
            if isinstance(node.func, ast.Name) and node.func.id == "reversed":
                return True
    return False


if __name__ == "__main__":
    sys.exit(main())
