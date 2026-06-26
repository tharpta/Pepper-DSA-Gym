def inward_pairs(nums):
    pairs = []
    left = 0
    right = len(nums)

    while left < right:
        pairs.append((nums[left], nums[right]))
        left += 1
        right -= 1

    return pairs
