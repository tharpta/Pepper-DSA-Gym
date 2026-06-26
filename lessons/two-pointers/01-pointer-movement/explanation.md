# Pointer Movement Basics

Two pointers means using two indexes to scan a sequence in a coordinated way.

For this lesson, the pattern is an inclusive inward scan:

- `left` starts at `0`
- `right` starts at `len(items) - 1`
- the loop is usually `while left < right`
- inspect `items[left]` and `items[right]`
- do the work for that pair
- move one or both pointers based on the goal

## The Last Valid Index

`len(nums)` is the number of items. It is not the final index.

For `nums = [10, 20, 30]`, the indexes are `0`, `1`, and `2`.

So the last valid index is:

```python
right = len(nums) - 1
```

For this lesson, `right = len(nums)` is wrong. That points one step past the end.

## Why `left < right`

`while left < right` keeps the scan on real mirrored pairs.

For `[10, 20, 30, 40]`, the pairs are:

- `(10, 40)`
- `(20, 30)`

For `[10, 20, 30]`, the only pair is:

- `(10, 30)`

The middle value has no partner. Do not invent one.

## Movement Is Not Always The Same

For simple mirror work, moving both pointers inward is usually correct:

```python
left += 1
right -= 1
```

For sorted target-sum problems, movement depends on the sum.

- If the sum is too small, move `left` forward.
- If the sum is too large, move `right` backward.

That comes later. First, drill the basic movement until it stops feeling slippery.

## Shortcuts Do Not Count

Python shortcuts are useful in real code. They are not useful when the rep is pointer movement.

Pepper rejects:

- slicing solutions like `nums[::-1]`
- `reversed(nums)`
- `nums.reverse()`

No shortcut reps. Do the pointer work.
